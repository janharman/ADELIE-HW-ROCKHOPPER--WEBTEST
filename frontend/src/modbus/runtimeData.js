const DEBUG_REGISTER_START = 0x16;
export const DEBUG_REGISTER_COUNT = 5;
export const RUNTIME_REGISTER_COUNT = DEBUG_REGISTER_START + DEBUG_REGISTER_COUNT;
export const PRESSURE_NOK_FIRST_BIT = 3;

export const PANEL_INPUT_STATUS = {
	firstBit: 4,
	labels: ['Remote Start', 'Panel SAFETY', 'Panel STOP', 'Panel START'],
};

export function formatExternalPressure(pascals) {
	if (Math.abs(pascals) >= 1000) {
		return { value: (pascals / 1000).toFixed(2), unit: 'kPa' };
	}
	return { value: pascals, unit: 'Pa' };
}

export function getPressureReading(data, channel) {
	if (!data || (data.errorBits & (1 << (PRESSURE_NOK_FIRST_BIT + channel)))) return null;
	const pressure = channel === 3 ? data.externalPressure : data.pressures?.[channel];
	return Number.isFinite(pressure) ? pressure : null;
}

export function decodeRuntimeData(data) {
	const view = new DataView(Uint8Array.from(data).buffer);
	const word = (register) => view.getUint16(register * 2, true);
	const temperature = (register) => view.getInt16(register * 2, true) / 10;

	// Rockhopper returns all runtime register values in little-endian order.
	return {
		statusBits: word(0),
		errorBits: word(1),
		pressures: [2, 4, 6].map((register) => view.getInt32(register * 2, true)),
		currents: [8, 9, 10].map(word),
		mcuTemperature: temperature(0x0b),
		externalTemperature: temperature(0x0c),
		externalHumidity: word(0x0d) / 100,
		atmosphericPressure: view.getUint32(0x0e * 2, true),
		externalPressure: view.getInt32(0x10 * 2, true),
		power24V: word(0x12) / 1000,
		power5V: word(0x13) / 1000,
		bandgap: word(0x14) / 1000,
		adcReference: word(0x15) / 1000,
		debug: Array.from({ length: DEBUG_REGISTER_COUNT }, (_, index) => word(DEBUG_REGISTER_START + index)),
	};
}
