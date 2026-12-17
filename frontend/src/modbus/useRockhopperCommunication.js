import { useCallback, useEffect, useRef, useState } from 'react';
import { calculateCurrentCalibration, calculatePressureZero, CALIBRATION_INPUTS, CALIBRATION_REGISTER_COUNT, CALIBRATION_START, decodeCalibration, encodeCalibration, PRESSURE_CALIBRATION_INPUTS } from './calibration';
import { decodeDeviceSetup, encodeDeviceSetup, DEVICE_SETUP_COUNT, DEVICE_SETUP_START, isPressureSensorConfigured } from './deviceSetup';
import { decodeFirmwareInfo, FIRMWARE_INFO_REGISTER_COUNT } from './firmwareInfo';
import { getRegisterData, ModbusResponseTimeout, writeMultipleCoils, READ_HOLDING_REGISTERS, READ_INPUT_REGISTERS, WRITE_MULTIPLE_REGISTERS } from './modbusProtocol';
import { decodeRuntimeData, getPressureReading, RUNTIME_REGISTER_COUNT } from './runtimeData';

const DEVICE_ID_START = 0x3000;
const RUNTIME_POLL_DELAY_MS = 450;
const MODBUS_ADDRESS_KEY = 'rockhopper_modbus_address';
const DEFAULT_MODBUS_ADDRESS = 245;
const CALIBRATION_SAMPLE_COUNT = 5;
const CALIBRATION_SAMPLE_DELAY_MS = 100;
const OUTPUT_COIL_RANGES = [
	[0, 4], // Relays 1 to 5.
	[16, 19], // Semaphore: green, orange, red, buzzer.
];

const isModbusAddress = (value) => Number.isInteger(value) && value >= 1 && value <= 253;

function loadModbusAddress() {
	try {
		const saved = Number(window.localStorage.getItem(MODBUS_ADDRESS_KEY));
		if (isModbusAddress(saved)) return saved;
	} catch {
		// Keep the default when browser storage is unavailable.
	}
	return DEFAULT_MODBUS_ADDRESS;
}

async function readRegisters(serial, address, functionCode, start, count, signal) {
	const response = await serial.sendAndReceive({
		address,
		functionCode,
		data: [start >> 8, start & 0xff, count >> 8, count & 0xff],
		responseLength: 5 + count * 2,
		signal,
	});
	signal?.throwIfAborted();
	return getRegisterData(response, count);
}

async function writeRegisters(serial, address, start, count, payload, signal) {
	const range = [start >> 8, start & 0xff, count >> 8, count & 0xff];
	const ack = await serial.sendAndReceive({
		address,
		functionCode: WRITE_MULTIPLE_REGISTERS,
		data: [...range, payload.length, ...payload],
		responseLength: 8,
		signal,
	});
	signal.throwIfAborted();
	if (!range.every((byte, index) => ack[index + 2] === byte)) {
		throw new Error('Unexpected Modbus write acknowledgement.');
	}
}

async function sampleCalibrationInputs(serial, address, inputs, signal, afterWrite = false) {
	const totals = inputs.map(() => 0);
	for (let sample = 0; sample < CALIBRATION_SAMPLE_COUNT; sample++) {
		if (afterWrite || sample > 0) await new Promise(resolve => setTimeout(resolve, CALIBRATION_SAMPLE_DELAY_MS));
		signal.throwIfAborted();
		const data = await readRegisters(serial, address, READ_INPUT_REGISTERS, 0, RUNTIME_REGISTER_COUNT, signal);
		const runtime = decodeRuntimeData(data);
		for (const [index, { currentChannel, pressureChannel, label }] of inputs.entries()) {
			const value = pressureChannel != null ? getPressureReading(runtime, pressureChannel)
				: runtime.errorBits & (1 << currentChannel) ? null : runtime.currents[currentChannel];
			if (!Number.isFinite(value)) throw new Error(`${label} has no valid reading for calibration.`);
			totals[index] += value;
		}
	}
	return totals.map((total) => total / CALIBRATION_SAMPLE_COUNT);
}

export function useRockhopperCommunication(readMode) {
	const serialRef = useRef(null);
	const selectionRef = useRef(null);
	const deviceWriteRef = useRef(null);
	const outputTestsRef = useRef(new Set());
	const connectionRef = useRef(null);
	const [lastResponse, setLastResponse] = useState([]);
	const [address, setAddress] = useState(loadModbusAddress);
	const [connection, setConnection] = useState(null);
	const [readError, setReadError] = useState('');
	const [firmwareInfo, setFirmwareInfo] = useState(null);
	const [lastFirmwareInfo, setLastFirmwareInfo] = useState(null);
	const [isPolling, setIsPolling] = useState(false);
	const [runtimeData, setRuntimeData] = useState(null);
	const [deviceSetup, setDeviceSetup] = useState(null);
	const isConnected = connection !== null;

	useEffect(() => {
		selectionRef.current = { mode: readMode };
	}, [readMode]);

	useEffect(() => {
		if (!isPolling || !connection) return;
		let stopped = false;
		let timer;
		let awaitingFirmware = true;
		let setupLoaded = false;

		const poll = async () => {
			if (deviceWriteRef.current || outputTestsRef.current.size) {
				timer = setTimeout(poll, RUNTIME_POLL_DELAY_MS);
				return;
			}
			const selection = selectionRef.current;
			try {
				if (awaitingFirmware) {
					const data = await readRegisters(serialRef.current, address, READ_HOLDING_REGISTERS, DEVICE_ID_START, FIRMWARE_INFO_REGISTER_COUNT);
					if (stopped) return;
					const info = decodeFirmwareInfo(data);
					setFirmwareInfo(info);
					setLastFirmwareInfo(info);
					setReadError('');
					awaitingFirmware = false;
				} else if (!setupLoaded && (selection.mode === 'setup' || selection.mode === 'test')) {
					const data = await readRegisters(serialRef.current, address, READ_HOLDING_REGISTERS, DEVICE_SETUP_START, DEVICE_SETUP_COUNT);
					if (stopped) return;
					setDeviceSetup(decodeDeviceSetup(data));
					setupLoaded = true;
				} else if (selection.mode === 'runtime' || selection.mode === 'test' || selection.mode === 'calibration') {
					const data = await readRegisters(serialRef.current, address, READ_INPUT_REGISTERS, 0x0000, RUNTIME_REGISTER_COUNT);
					if (stopped) return;
					if (selectionRef.current === selection) setRuntimeData(decodeRuntimeData(data));
				}
			} catch (error) {
				if (stopped) return;
				// An in-flight read can time out while the output test takes over the port.
				if (outputTestsRef.current.size && error instanceof ModbusResponseTimeout) {
					timer = setTimeout(poll, RUNTIME_POLL_DELAY_MS);
					return;
				}
				if (!awaitingFirmware && selection.mode === 'calibration') {
					if (selectionRef.current === selection) setRuntimeData(null);
					timer = setTimeout(poll, RUNTIME_POLL_DELAY_MS);
					return;
				}
				if (!awaitingFirmware) {
					awaitingFirmware = true;
					setFirmwareInfo(null);
					setRuntimeData(null);
					setDeviceSetup(null);
					setupLoaded = false;
				}
				setReadError(error.message);
			}
			timer = setTimeout(poll, RUNTIME_POLL_DELAY_MS);
		};

		poll();
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	}, [address, connection, isPolling]);

	const clearDeviceData = () => {
		deviceWriteRef.current?.abort(new Error('The active device changed during the write.'));
		setFirmwareInfo(null);
		setReadError('');
		setRuntimeData(null);
		setDeviceSetup(null);
		setLastResponse([]);
	};

	const saveDeviceSetup = async (changes) => {
		const selection = selectionRef.current;
		if (!connection || !deviceSetup || selection?.mode !== 'setup' || deviceWriteRef.current) {
			throw new Error('Device setup is unavailable.');
		}
		const write = new AbortController();
		deviceWriteRef.current = write;
		try {
			const payload = encodeDeviceSetup(changes, deviceSetup);
			const serial = serialRef.current;
			await writeRegisters(serial, address, DEVICE_SETUP_START, DEVICE_SETUP_COUNT, payload, write.signal);
			const actual = await readRegisters(serial, address, READ_HOLDING_REGISTERS, DEVICE_SETUP_START, DEVICE_SETUP_COUNT, write.signal);
			// Check the editable flags and all four modules. Firmware may normalize reserved bits.
			const flagsMatch = (actual[0] & 0x03) === (payload[0] & 0x03);
			const modulesMatch = actual.slice(2, 10).every((byte, index) => byte === payload[index + 2]);
			setDeviceSetup(decodeDeviceSetup(actual));
			if (!flagsMatch || !modulesMatch) throw new Error('Read-back values did not match the requested setup.');
		} finally {
			deviceWriteRef.current = null;
		}
	};

	const accessCalibration = useCallback(async ({ edits, writeCpu, readSignal, sensorPoint } = {}) => {
		const serial = serialRef.current;
		const canAccess = readMode === 'test' ? !edits : readMode === 'calibration' && !sensorPoint;
		if (!serial || !connection || connectionRef.current !== connection || !firmwareInfo
			|| !canAccess) {
			throw new Error('Calibration constants are unavailable.');
		}
		const read = async (signal) => decodeCalibration(await readRegisters(
			serial, address, READ_HOLDING_REGISTERS, CALIBRATION_START, CALIBRATION_REGISTER_COUNT, signal,
		));
		if (!edits && !sensorPoint) {
			await Promise.all(outputTestsRef.current);
			readSignal?.throwIfAborted();
			if (connectionRef.current !== connection) throw new Error('The active device changed.');
			const constants = await read(readSignal);
			if (connectionRef.current !== connection) throw new Error('The active device changed.');
			return constants;
		}
		const pressureInputs = sensorPoint?.type === 'pressure'
			? PRESSURE_CALIBRATION_INPUTS.filter(({ pressureChannel }) => isPressureSensorConfigured(deviceSetup, pressureChannel))
			: null;
		if (pressureInputs?.length === 0) throw new Error('No configured pressure sensors are available for calibration.');
		if (deviceWriteRef.current || outputTestsRef.current.size) throw new Error('Another Modbus operation is in progress.');

		const operation = new AbortController();
		deviceWriteRef.current = operation;
		const { signal } = operation;
		try {
			const current = await read(signal);
			let changes = edits;
			let inputs;
			if (sensorPoint) {
				const { type, channel, reference } = sensorPoint;
				if (pressureInputs) {
					inputs = pressureInputs;
				} else {
					const input = CALIBRATION_INPUTS.find(({ currentChannel }) => currentChannel === channel);
					if (!Number.isInteger(channel) || !input) throw new Error('Invalid calibration channel.');
					inputs = [input];
				}
				const measurements = await sampleCalibrationInputs(serial, address, inputs, signal);
				changes = Object.fromEntries(inputs.map((input, i) => {
					const index = CALIBRATION_INPUTS.indexOf(input);
					const row = current.rows[index];
					const edit = type === 'pressure'
						? calculatePressureZero(row, measurements[i]) : calculateCurrentCalibration(row, measurements[i], reference);
					return [index, edit];
				}));
			}
			const payload = encodeCalibration(current, changes, !sensorPoint && writeCpu);
			await writeRegisters(serial, address, CALIBRATION_START, CALIBRATION_REGISTER_COUNT, payload, signal);
			const actual = await read(signal);
			const expected = decodeCalibration(payload);
			if (!expected.rows.every(({ offset, gain }, index) =>
				actual.rows[index].offset === offset && actual.rows[index].gain === gain)) {
				throw new Error('Read-back calibration constants do not match the write.');
			}
			if (!inputs) return actual;
			const measurements = await sampleCalibrationInputs(serial, address, inputs, signal, true);
			if (!pressureInputs) return { measured: measurements[0] };
			const byChannel = PRESSURE_CALIBRATION_INPUTS.map(() => null);
			pressureInputs.forEach(({ pressureChannel }, index) => {
				byChannel[pressureChannel] = Math.round(measurements[index]);
			});
			return { measurements: byChannel };
		} finally {
			deviceWriteRef.current = null;
		}
	}, [address, connection, deviceSetup, firmwareInfo, readMode]);

	const pausePollingForOutputTest = useCallback(() => {
		let resolve;
		const finished = new Promise((complete) => { resolve = complete; });
		outputTestsRef.current.add(finished);
		return () => {
			outputTestsRef.current.delete(finished);
			resolve();
		};
	}, []);

	const writeOutputCoils = useCallback(async (start, states) => {
		if (!Array.isArray(states) || states.length === 0 || !Number.isInteger(start)
			|| !OUTPUT_COIL_RANGES.some(([first, last]) => start >= first && start + states.length - 1 <= last)) {
			throw new RangeError('Coil write must stay within the relay or semaphore output range.');
		}
		const serial = serialRef.current;
		if (!connection || connectionRef.current !== connection || !serial) throw new Error('Serial port disconnected');
		if (deviceWriteRef.current) throw new Error('Another Modbus write is in progress.');

		const write = new AbortController();
		deviceWriteRef.current = write;
		try {
			await writeMultipleCoils(serial, address, start, states, write.signal);
		} finally {
			deviceWriteRef.current = null;
		}
	}, [address, connection]);

	const handleConnectionChange = (connected) => {
		// A reopened port must perform the firmware read even if React batches the connection events.
		connectionRef.current = connected ? Symbol('serial connection') : null;
		setConnection(connectionRef.current);
		setIsPolling(connected);
		clearDeviceData();
	};

	const changeModbusAddress = (newAddress) => {
		if (!isModbusAddress(newAddress)) return address;
		try {
			window.localStorage.setItem(MODBUS_ADDRESS_KEY, String(newAddress));
		} catch {
			// The address is still usable for this session.
		}
		if (newAddress !== address) {
			clearDeviceData();
			setAddress(newAddress);
		}
		return newAddress;
	};

	const togglePolling = () => {
		if (!isPolling) {
			setFirmwareInfo(null);
			setReadError('');
			setRuntimeData(null);
			setDeviceSetup(null);
		}
		setIsPolling(!isPolling);
	};

	return {
		address, deviceSetup, firmwareInfo, isConnected, isPolling, lastFirmwareInfo, lastResponse, readError, runtimeData, serialRef,
		accessCalibration, changeModbusAddress, handleConnectionChange, pausePollingForOutputTest, saveDeviceSetup,
		setLastResponse, togglePolling, writeOutputCoils,
	};
}
