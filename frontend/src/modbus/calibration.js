export const CALIBRATION_START = 0x2000;
const GAIN_SCALE = 1024;
const RECORD_BYTES = 8;
const WRITE_CPU_FLAG = 0x450000;
export const CURRENT_CALIBRATION_POINTS = [4000, 20000];

export const CALIBRATION_INPUTS = [
	{ label: 'Current Sensor #1', currentChannel: 0 },
	{ label: 'Current Sensor #2', currentChannel: 1 },
	{ label: 'Current Sensor #3', currentChannel: 2 },
	{ label: 'MCU Temperature', cpu: true, field: 'mcuTemperature', unit: '°C', decimals: 1 },
	{ label: 'Power 24 VDC', cpu: true, field: 'power24V', unit: 'V', decimals: 2 },
	{ label: 'Power 5 VDC', cpu: true, field: 'power5V', unit: 'V', decimals: 2 },
	{ label: 'Bandgap Ref', cpu: true, field: 'bandgap', unit: 'V', decimals: 3 },
	{ label: 'ADC VREFH Voltage', cpu: true, field: 'adcReference', unit: 'V', decimals: 3 },
	{ label: 'Pressure Sensor #1', pressureChannel: 0 },
	{ label: 'Pressure Sensor #2', pressureChannel: 1 },
	{ label: 'Pressure Sensor #3', pressureChannel: 2 },
	{ label: 'External High Pressure', pressureChannel: 3 },
	{ label: 'External Temperature', field: 'externalTemperature', unit: '°C', decimals: 1 },
	{ label: 'External Humidity', field: 'externalHumidity', unit: '%', decimals: 2 },
	{ label: 'External Atmospheric Pressure', field: 'atmosphericPressure', unit: 'kPa', decimals: 2, divisor: 1000 },
];

const METADATA_OFFSET = CALIBRATION_INPUTS.length * RECORD_BYTES;
export const CALIBRATION_REGISTER_COUNT = (METADATA_OFFSET + RECORD_BYTES) / 2;
export const PRESSURE_CALIBRATION_INPUTS = CALIBRATION_INPUTS.filter(({ pressureChannel }) => pressureChannel != null);

export function decodeCalibration(data) {
	const view = new DataView(Uint8Array.from(data).buffer);
	return {
		rows: CALIBRATION_INPUTS.map((_, index) => {
			const start = index * RECORD_BYTES;
			return { offset: view.getInt32(start, true), gain: view.getInt32(start + 4, true) };
		}),
		date: view.getUint32(METADATA_OFFSET, true),
		time: view.getUint32(METADATA_OFFSET + 4, true) & 0xffff,
	};
}

export function formatGain(gain) {
	return (gain / GAIN_SCALE).toFixed(3);
}

export function formatCalibrationStamp(data) {
	if (!data) return ['—', '—'];
	if (!data.date) return ['Factory', 'Initial'];
	const date = data.date.toString(16).padStart(6, '0');
	const time = data.time.toString(16).padStart(4, '0');
	return [`${date.slice(0, 2)}-${date.slice(2, 4)}-${date.slice(4)}`, `${time.slice(0, 2)}:${time.slice(2)}`];
}

export function calculateCurrentCalibration(row, measured, reference) {
	const [low, high] = CURRENT_CALIBRATION_POINTS;
	if (!CURRENT_CALIBRATION_POINTS.includes(reference) || !Number.isFinite(measured) || row.gain <= 0) {
		throw new Error('Current calibration requires a valid measurement and a positive gain.');
	}

	// Invert (ADC_RAW_DATA - OFFSET) * GAIN to recover the input at each point.
	const scale = GAIN_SCALE / row.gain;
	const measuredInput = row.offset + measured * scale;
	const lowInput = reference === low ? measuredInput : row.offset + low * scale;
	const highInput = reference === high ? measuredInput : row.offset + high * scale;
	const span = highInput - lowInput;
	if (span <= 0) throw new Error('The measured current is inconsistent with the selected reference.');

	const gain = checkInt32(Math.round((high - low) * GAIN_SCALE / span), 'Current gain');
	if (gain === 0) throw new Error('Current gain is below the supported range.');
	const offset = checkInt32(Math.round(measuredInput - reference * GAIN_SCALE / gain), 'Current offset');
	return { offset: String(offset), gain: String(gain / GAIN_SCALE) };
}

export function calculatePressureZero(row, measured) {
	if (!Number.isFinite(measured) || row.gain <= 0) {
		throw new Error('Pressure calibration requires a valid measurement and a positive gain.');
	}
	const offset = checkInt32(Math.round(row.offset + measured * GAIN_SCALE / row.gain), 'Pressure offset');
	return { offset: String(offset) };
}

export function encodeCalibration(data, edits, writeCpu, now = new Date()) {
	const bytes = new Uint8Array(CALIBRATION_REGISTER_COUNT * 2);
	const view = new DataView(bytes.buffer);
	for (const [index, { label, cpu }] of CALIBRATION_INPUTS.entries()) {
		const previous = data.rows[index];
		const edit = cpu && !writeCpu ? undefined : edits[index];
		const offset = edit?.offset == null ? previous.offset : parseInteger(edit.offset, `${label} offset`);
		const gain = edit?.gain == null ? previous.gain : parseGain(edit.gain, `${label} gain`);
		view.setInt32(index * RECORD_BYTES, offset, true);
		view.setInt32(index * RECORD_BYTES + 4, gain, true);
	}

	const bcd = (...parts) => Number.parseInt(parts.map((part) => String(part).padStart(2, '0')).join(''), 16);
	view.setUint32(METADATA_OFFSET, bcd(now.getFullYear() % 100, now.getMonth() + 1, now.getDate()), true);
	view.setUint32(METADATA_OFFSET + 4, bcd(now.getHours(), now.getMinutes()) | (writeCpu ? WRITE_CPU_FLAG : 0), true);
	return bytes;
}

function checkInt32(value, label) {
	if (!Number.isInteger(value) || value < -0x80000000 || value > 0x7fffffff) {
		throw new Error(`${label} is outside the supported range.`);
	}
	return value;
}

function parseInteger(text, label) {
	if (!/^[+-]?\d+$/.test(text.trim())) throw new Error(`${label} must be an integer.`);
	return checkInt32(Number(text), label);
}

function parseGain(text, label) {
	const normalized = text.trim().replace(',', '.');
	if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) throw new Error(`${label} must be a number.`);
	return checkInt32(Math.round(Number(normalized) * GAIN_SCALE), label);
}
