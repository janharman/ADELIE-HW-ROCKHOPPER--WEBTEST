import React, { useCallback, useEffect, useState } from 'react';
import { CALIBRATION_INPUTS, formatCalibrationStamp, formatGain } from '../modbus/calibration';
import { formatExternalPressure, getPressureReading } from '../modbus/runtimeData';
import './Calibration.css';

function formatLiveValue(sample, { currentChannel, pressureChannel, field, unit, decimals, divisor = 1 }) {
	if (!sample) return '—';
	if (currentChannel != null) return `${(sample.currents[currentChannel] / 1000).toFixed(3)} mA`;
	if (pressureChannel != null) {
		const pressure = getPressureReading(sample, pressureChannel);
		if (pressure == null) return '—';
		if (pressureChannel < 3) return `${pressure} Pa`;
		const external = formatExternalPressure(pressure);
		return `${external.value} ${external.unit}`;
	}
	return `${(sample[field] / divisor).toFixed(decimals)} ${unit}`;
}

export default function Calibration({ ready, onAccess, runtimeData }) {
	const [data, setData] = useState(null);
	const [edits, setEdits] = useState({});
	const [writeCpu, setWriteCpu] = useState(false);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState('');
	const [saved, setSaved] = useState(false);
	const [date, time] = formatCalibrationStamp(data);
	const hasChanges = CALIBRATION_INPUTS.some(({ cpu }, index) =>
		(!cpu || writeCpu) && Object.values(edits[index] ?? {}).some((value) => value !== undefined));

	const replaceEdits = (update) => {
		setEdits(update);
		setError('');
		setSaved(false);
	};

	const setDefaultValues = () => {
		replaceEdits(Object.fromEntries(data.rows.map(({ offset, gain }, index) => [
			index,
			!CALIBRATION_INPUTS[index].cpu || writeCpu
				? { offset: offset === 0 ? undefined : '0', gain: gain === 1024 ? undefined : '1.000' }
				: {},
		])));
	};

	const access = useCallback(async (options = {}) => {
		const { edits: changes, readSignal } = options;
		setPending(true);
		setError('');
		setSaved(false);
		try {
			const constants = await onAccess(options);
			if (readSignal?.aborted) return;
			setData(constants);
			setEdits({});
			setSaved(Boolean(changes));
		} catch (failure) {
			if (!readSignal?.aborted) setError(failure.message);
		} finally {
			if (!readSignal?.aborted) setPending(false);
		}
	}, [onAccess]);

	useEffect(() => {
		if (!ready) return;
		const load = new AbortController();
		access({ readSignal: load.signal });
		return () => load.abort();
	}, [ready, access]);

	return (
		<section className="calibration" aria-label="Calibration Constants" aria-busy={pending}>
			<div className="calibration-actions">
				<button type="button" className="device-setup-save" disabled={!ready || pending} onClick={() => access()}>
					Read Constants
				</button>
				<button type="button" className="device-setup-save" disabled={!data || pending} onClick={setDefaultValues}>
					Set Default to All
				</button>
				<label>
					<input type="checkbox" checked={writeCpu} disabled={!data || pending}
						onChange={(event) => {
							setWriteCpu(event.target.checked);
							setSaved(false);
							setError('');
						}} />
					Write Even CPU Calibration Constants
				</label>
			</div>
			<div className="calibration-table-wrap">
				<table className="calibration-table">
					<caption>Calibration Constants</caption>
					<thead>
						<tr><th scope="col">Input</th><th scope="col">Offset</th><th scope="col">Gain</th><th scope="col">Live Value</th></tr>
					</thead>
					<tbody>
						{CALIBRATION_INPUTS.map((input, index) => {
							const { label, cpu } = input;
							const row = data?.rows[index];
							const disabled = !row || pending || (cpu && !writeCpu);
							const baseline = row ? { offset: String(row.offset), gain: formatGain(row.gain) } : {};
							return (
								<tr key={label}>
									<th scope="row">{label}</th>
									{['offset', 'gain'].map((field) => (
										<td key={field}>
											<input aria-label={`${label} ${field}`} inputMode={field === 'offset' ? 'numeric' : 'decimal'}
												value={edits[index]?.[field] ?? baseline[field] ?? ''} placeholder="—" disabled={disabled}
												onChange={(event) => {
													const value = event.target.value;
													replaceEdits((previous) => ({
														...previous, [index]: {
															...previous[index], [field]: value === baseline[field] ? undefined : value,
														},
													}));
												}} />
										</td>
									))}
									<td className="calibration-live-value">{formatLiveValue(runtimeData, input)}</td>
								</tr>
							);
						})}
					</tbody>
					<tfoot>
						<tr><th scope="row">Last Calibration</th><td>{date}</td><td>{time}</td><td /></tr>
					</tfoot>
				</table>
			</div>
			<div className="calibration-actions">
				<button type="button" className="device-setup-save"
					disabled={!ready || !data || !hasChanges || pending} onClick={() => access({ edits, writeCpu })}>
					Write Constants to Device
				</button>
				<code>Displayed value = (ADC raw data − Offset) × Gain</code>
			</div>
			{error && <p className="register-read-error" role="alert">{error}</p>}
			{saved && <p className="device-setup-status" role="status">Saved and verified.</p>}
		</section>
	);
}
