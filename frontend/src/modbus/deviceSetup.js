export const DEVICE_SETUP_START = 0x0000;
export const DEVICE_SETUP_COUNT = 6;

export function isPressureSensorConfigured(setup, channel) {
	return setup?.modules[channel]?.type > 0;
}

export function decodeDeviceSetup(data) {
	const view = new DataView(Uint8Array.from(data).buffer);
	const flags = view.getUint16(0, true);
	return {
		flags,
		reserved: view.getUint16(10, true),
		terminateSlave: Boolean(flags & 0x01),
		terminateMaster: Boolean(flags & 0x02),
		modules: Array.from({ length: 4 }, (_, index) => {
			const offset = (index + 1) * 2;
			// Low byte is the sensor type, high byte is its range option.
			return { type: view.getUint8(offset), range: view.getUint8(offset + 1) };
		}),
	};
}

export function encodeDeviceSetup(changes, currentSetup) {
	const data = new Uint8Array(DEVICE_SETUP_COUNT * 2);
	const view = new DataView(data.buffer);
	const flags = (currentSetup.flags & ~0x03) | Number(changes.terminateSlave) | (Number(changes.terminateMaster) << 1);
	view.setUint16(0, flags, true);
	changes.modules.forEach(({ type, range }, index) => {
		const offset = (index + 1) * 2;
		view.setUint8(offset, type);
		view.setUint8(offset + 1, range);
	});
	view.setUint16(10, currentSetup.reserved, true);
	return data;
}
