import { CALIBRATION_INPUTS, formatCalibrationStamp, formatGain } from '../modbus/calibration';

const LABEL_COLUMN_WIDTH = 34;
const REFERENCE_COLUMN_WIDTH = 15;
const OFFSET_COLUMN_WIDTH = 14;
const GAIN_COLUMN_WIDTH = 12;

export function formatTestReportFilename(firmwareInfo, date = new Date()) {
	const serialNumber = String(firmwareInfo.id & 0xffff).padStart(4, '0');
	const lines = firmwareInfo.info.split('\n');
	if (firmwareInfo.infoTruncated) lines.pop();
	const hardware = lines.find((line) => /^HW:/i.test(line))?.match(/^HW:\s*H?(\d{2}[A-Z])\s*$/i)?.[1]
		?? lines.find((line) => /^Model:/i.test(line))?.match(/H(\d{2}[A-Z])\s*$/i)?.[1];
	const hardwareLabel = hardware ? `H${hardware.toUpperCase()}` : `0x${firmwareInfo.hardware.toString(16).toUpperCase()}`;
	const localDate = [date.getFullYear() % 100, date.getMonth() + 1, date.getDate()]
		.map((part) => String(part).padStart(2, '0')).join('');
	return `Rockhopper_${serialNumber}_${hardwareLabel}_${localDate}.txt`;
}

export function createTestReport({
	address, firmwareInfo, steps, calibration, calibrationChecks,
	savedAt = new Date(), filename = formatTestReportFilename(firmwareInfo, savedAt),
}) {
	const serialNumber = firmwareInfo.id & 0xffff;
	const timestamp = savedAt.toISOString();
	const [calibrationDate, calibrationTime] = formatCalibrationStamp(calibration);
	const divider = '-'.repeat(64);
	const footerTitle = 'End of test report';
	const tester = 'Tester: Jan';
	const lines = [
		'Rockhopper Test Report',
		'Saved (UTC)'.padEnd(LABEL_COLUMN_WIDTH) + timestamp,
		'Serial number'.padEnd(LABEL_COLUMN_WIDTH) + serialNumber,
		'Modbus address'.padEnd(LABEL_COLUMN_WIDTH) + address,
		...firmwareInfo.info.trim().split(/\r?\n/),
		'',
		'Test steps',
		...steps.flatMap(({ label, state, readings }, index) => [
			divider,
			`${index + 1}. ${label}`,
			divider,
			'  Status'.padEnd(LABEL_COLUMN_WIDTH) + state,
			...readings.map(([name, value]) => `  ${name}`.padEnd(LABEL_COLUMN_WIDTH) + (value ?? '-')),
		]),
		divider,
		'',
		'Calibration checks',
		'Input'.padEnd(LABEL_COLUMN_WIDTH) + 'Reference'.padEnd(REFERENCE_COLUMN_WIDTH) + 'Measured after calibration',
		...calibrationChecks.map(({ label, reference, measured, unit }) =>
			label.padEnd(LABEL_COLUMN_WIDTH) + `${reference} ${unit}`.padEnd(REFERENCE_COLUMN_WIDTH) + `${measured} ${unit}`),
		'',
		'Calibration constants read from Rockhopper',
		'Last calibration'.padEnd(LABEL_COLUMN_WIDTH) + `${calibrationDate}  ${calibrationTime}`,
		'Input'.padEnd(LABEL_COLUMN_WIDTH) + 'Offset'.padEnd(OFFSET_COLUMN_WIDTH)
			+ 'Gain'.padEnd(GAIN_COLUMN_WIDTH) + 'Gain (raw)',
		...CALIBRATION_INPUTS.map(({ label }, index) => {
			const { offset, gain } = calibration.rows[index];
			return label.padEnd(LABEL_COLUMN_WIDTH) + String(offset).padEnd(OFFSET_COLUMN_WIDTH)
				+ formatGain(gain).padEnd(GAIN_COLUMN_WIDTH) + gain;
		}),
		'',
		divider,
		footerTitle.padEnd(divider.length - tester.length) + tester,
		'',
	];
	return {
		filename,
		content: lines.join('\r\n'),
	};
}

export function downloadTestReport({ filename, content }) {
	const url = URL.createObjectURL(new Blob(['\uFEFF', content], { type: 'text/plain;charset=utf-8' }));
	const link = document.createElement('a');
	link.href = url;
	link.download = filename;
	document.body.appendChild(link);
	try {
		link.click();
	} finally {
		link.remove();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
}
