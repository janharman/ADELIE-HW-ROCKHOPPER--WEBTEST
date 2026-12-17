import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { createModbusFrame, ModbusResponseTimeout, validateModbusResponse, WRITE_MULTIPLE_COILS } from '../modbus/modbusProtocol';
import './SerialManager.css';

const STORAGE_KEY = 'rockhopper_serial_port_index';
const PORT_OPTIONS = { baudRate: 19200, dataBits: 8, parity: 'none', stopBits: 2, flowControl: 'none' };
// At 19200 baud and 8N2, the RTU inter-frame interval is just over 2 ms.
const FRAME_GAP_MS = 3;

function formatFrame(frame) {
	return Array.from(frame, (byte) => byte.toString(16).padStart(2, '0')).join(' ').toUpperCase();
}

function finishResponse(session, error, frame) {
	const pending = session.pending;
	if (!pending) return;
	session.pending = null;
	clearTimeout(pending.timer);
	if (error) pending.reject(error);
	else pending.resolve(frame);
}

async function readResponses(session) {
	const reader = session.port.readable.getReader();
	session.reader = reader;
	try {
		while (!session.closed) {
			const { value, done } = await reader.read();
			if (done) break;
			const pending = session.pending;
			if (!pending) continue;
			pending.bytes.push(...value);
			const isException = pending.bytes[1] === (pending.functionCode | 0x80);
			const length = isException ? 5 : pending.responseLength;
			if (pending.bytes.length >= length) {
				finishResponse(session, null, pending.bytes.slice(0, length));
			}
		}
	} finally {
		reader.releaseLock();
		session.reader = null;
	}
}

async function exchange(session, { address, functionCode, data = [], responseLength, responseAddress = address, timeoutMs = 500 }, onResponse) {
	if (session.closed || !session.port.writable) throw new Error('Serial port disconnected');
	if (!Number.isInteger(responseLength) || responseLength < 4 || responseLength > 256) {
		throw new RangeError('Invalid Modbus response length');
	}

	const request = createModbusFrame(address, functionCode, data);
	const coilRequest = functionCode === WRITE_MULTIPLE_COILS ? formatFrame(request) : null;
	const writer = session.port.writable.getWriter();
	const response = new Promise((resolve, reject) => {
		const timer = setTimeout(() => finishResponse(session, new ModbusResponseTimeout()), timeoutMs);
		session.pending = { timer, resolve, reject, bytes: [], responseLength, functionCode };
	});
	const write = writer.write(request).finally(() => writer.releaseLock());

	try {
		if (coilRequest) console.debug('Modbus 0x0F TX:', coilRequest);
		const [frame] = await Promise.all([response, write]);
		if (coilRequest) console.debug('Modbus 0x0F RX:', formatFrame(frame));
		onResponse?.(frame);
		validateModbusResponse(frame, responseAddress, functionCode);
		return frame;
	} catch (error) {
		if (coilRequest) console.warn('Modbus 0x0F:', coilRequest, error.message);
		throw error;
	} finally {
		finishResponse(session, new Error('Modbus exchange ended'));
		await write.catch(() => {});
		await new Promise(resolve => setTimeout(resolve, FRAME_GAP_MS));
	}
}

const SerialManager = forwardRef(function SerialManager({ onConnectionChange, onResponse }, ref) {
	const [status, setStatus] = useState('Disconnected');
	const [busy, setBusy] = useState(false);
	const sessionRef = useRef(null);
	const changingPort = useRef(false);
	const mounted = useRef(false);

	const disconnect = async (session = sessionRef.current) => {
		if (!session || session.closed) return;
		session.closed = true;
		if (sessionRef.current === session) {
			sessionRef.current = null;
			if (mounted.current) onConnectionChange?.(false);
		}
		finishResponse(session, new Error('Serial port disconnected'));
		try {
			await session.reader?.cancel();
		} catch (error) {
			console.debug('Serial reader already stopped:', error);
		}
		try {
			await session.port.close();
		} catch (error) {
			console.debug('Serial port already closed:', error);
		}
		if (mounted.current && !sessionRef.current) setStatus('Disconnected');
	};

	const initializePort = async (port, index) => {
		await disconnect();
		await port.open(PORT_OPTIONS);
		if (!mounted.current) {
			await port.close();
			return;
		}
		const session = { port, reader: null, pending: null, closed: false, queue: Promise.resolve() };
		sessionRef.current = session;
		setStatus(`Connected (Port #${index + 1})`);
		onConnectionChange?.(true);
		readResponses(session)
			.catch(error => console.warn('Serial receive error:', error))
			.finally(() => disconnect(session));
		localStorage.setItem(STORAGE_KEY, String(index));
	};

	const changePort = async (selectPort) => {
		if (changingPort.current) return;
		changingPort.current = true;
		setBusy(true);
		try {
			const selection = await selectPort();
			if (mounted.current && selection) await initializePort(...selection);
		} catch (error) {
			if (error.name !== 'NotFoundError') {
				console.error('Failed to open serial port:', error);
				if (mounted.current && !sessionRef.current) setStatus('Error Opening Port');
			}
		} finally {
			changingPort.current = false;
			if (mounted.current) setBusy(false);
		}
	};

	useEffect(() => {
		mounted.current = true;
		const serial = navigator.serial;
		const handleDisconnect = (event) => {
			const session = sessionRef.current;
			if (session && (event.target === session.port || event.port === session.port)) disconnect(session);
		};
		serial?.addEventListener('disconnect', handleDisconnect);
		if (serial) {
			changePort(async () => {
				const savedIndex = localStorage.getItem(STORAGE_KEY);
				if (savedIndex === null) return null;
				const ports = await serial.getPorts();
				const index = Number(savedIndex);
				return ports[index] ? [ports[index], index] : null;
			});
		}
		return () => {
			mounted.current = false;
			serial?.removeEventListener('disconnect', handleDisconnect);
			disconnect();
		};
	}, []);

	useImperativeHandle(ref, () => ({
		sendAndReceive(command) {
			const session = sessionRef.current;
			if (!session) return Promise.reject(new Error('Serial port disconnected'));
			// Keep every request on the session on which it was queued.
			const request = session.queue.then(() => {
				command.signal?.throwIfAborted();
				return exchange(session, command, onResponse);
			});
			session.queue = request.catch(() => {});
			return request;
		},
	}));

	const connectManually = () => changePort(async () => {
		const port = await navigator.serial.requestPort();
		const ports = await navigator.serial.getPorts();
		return [port, Math.max(0, ports.indexOf(port))];
	});

	const disconnectManually = async () => {
		changingPort.current = true;
		setBusy(true);
		setStatus('Disconnecting...');
		try {
			await disconnect();
		} finally {
			changingPort.current = false;
			if (mounted.current) setBusy(false);
		}
	};

	return (
		<div>
			<div className="status-badge-container">
				<div className={`status-badge ${sessionRef.current ? 'online' : 'offline'}`}>
					{navigator.serial ? status : 'Web Serial unavailable'}
				</div>
			</div>
			<div className="serial-btn-row">
				<button className="btn-conn" onClick={connectManually} disabled={busy || !navigator.serial}>
					{sessionRef.current ? 'Change Port' : 'Connect Hardware'}
				</button>
				{sessionRef.current && (
					<button className="btn-disc" onClick={disconnectManually} disabled={busy}>Disconnect</button>
				)}
			</div>
		</div>
	);
});

export default SerialManager;
