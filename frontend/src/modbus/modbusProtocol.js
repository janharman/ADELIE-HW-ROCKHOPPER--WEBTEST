export const READ_HOLDING_REGISTERS = 0x03;
export const READ_INPUT_REGISTERS = 0x04;
export const WRITE_MULTIPLE_COILS = 0x0f;
export const WRITE_MULTIPLE_REGISTERS = 0x10;

export class ModbusResponseTimeout extends Error {
	constructor() {
		super('Modbus response timeout');
		this.name = 'ModbusResponseTimeout';
	}
}

export async function writeMultipleCoils(serial, address, start, states, signal) {
	const count = states.length;
	if (!Number.isInteger(start) || start < 0 || count < 1 || count > 0x07b0 || start + count > 0x10000) {
		throw new RangeError('Invalid Modbus coil range');
	}

	const byteCount = Math.ceil(count / 8);
	const values = new Uint8Array(byteCount);
	for (let index = 0; index < count; index++) {
		if (typeof states[index] !== 'boolean') throw new TypeError('Coil states must be boolean');
		if (states[index]) values[index >> 3] |= 1 << (index & 7);
	}

	const range = [start >> 8, start & 0xff, count >> 8, count & 0xff];
	const ack = await serial.sendAndReceive({
		address,
		functionCode: WRITE_MULTIPLE_COILS,
		data: [...range, byteCount, ...values],
		responseLength: 8,
		signal,
	});
	signal?.throwIfAborted();
	if (ack.length !== 8 || !range.every((byte, index) => ack[index + 2] === byte)) {
		throw new Error('Unexpected Modbus coil write acknowledgement.');
	}
}

export function getRegisterData(frame, count) {
	const byteCount = count * 2;
	if (frame[2] !== byteCount || frame.length !== byteCount + 5) {
		throw new Error('Unexpected Modbus register response length');
	}
	return frame.slice(3, 3 + byteCount);
}

export function calculateModbusCrc(bytes) {
	let crc = 0xffff;
	for (const byte of bytes) {
		crc ^= byte;
		for (let bit = 0; bit < 8; bit++) {
			crc = (crc & 1) ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
		}
	}
	return [crc & 0xff, crc >>> 8];
}

export function createModbusFrame(address, functionCode, data) {
	const message = [address, functionCode, ...data];
	return Uint8Array.from([...message, ...calculateModbusCrc(message)]);
}

export function validateModbusResponse(frame, address, functionCode) {
	const [crcLow, crcHigh] = calculateModbusCrc(frame.slice(0, -2));
	if (frame.at(-2) !== crcLow || frame.at(-1) !== crcHigh) {
		throw new Error('Invalid Modbus response CRC');
	}
	if (address !== null && frame[0] !== address) {
		throw new Error('Unexpected Modbus response address');
	}
	if (frame[1] === (functionCode | 0x80)) {
		const code = frame[2].toString(16).padStart(2, '0');
		throw new Error(`Modbus exception 0x${code}`);
	}
	if (frame[1] !== functionCode) {
		throw new Error('Unexpected Modbus response function');
	}
}
