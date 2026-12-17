const HEADER_SIZE = 24;
const INFO_SIZE = 180;
export const FIRMWARE_INFO_REGISTER_COUNT = (HEADER_SIZE + INFO_SIZE) / 2;

export function decodeFirmwareInfo(data) {
	if (data.length < HEADER_SIZE) {
		throw new Error('Incomplete firmware information');
	}

	// This register block returns the C structure in native little-endian byte order.
	const bytes = Uint8Array.from(data);
	const view = new DataView(bytes.buffer);
	const text = bytes.subarray(HEADER_SIZE, HEADER_SIZE + INFO_SIZE);
	const terminator = text.indexOf(0);
	return {
		id: view.getUint32(0, true),
		firmware: view.getUint32(4, true),
		hardware: view.getUint32(8, true),
		date: view.getUint32(12, true),
		bootloader: view.getUint32(16, true),
		firmwareCrc: view.getUint32(20, true),
		info: new TextDecoder().decode(terminator < 0 ? text : text.subarray(0, terminator)),
		infoTruncated: terminator < 0 && text.length < INFO_SIZE,
	};
}
