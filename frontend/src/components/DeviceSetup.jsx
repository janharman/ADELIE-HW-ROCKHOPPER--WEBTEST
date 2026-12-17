import React, { useState } from 'react';
import './DeviceSetup.css';

const SENSOR_TYPES = [
	{ name: 'Empty Position', ranges: [] },
	{
		name: 'Pressure Sensor Superior HV160',
		ranges: [
			'Auto Range up to ±60 inH₂O (±14945 Pa, ±2.17 psi)',
			'±2.5 inH₂O (±623 Pa, ±0.09 psi)',
			'±5 inH₂O (±1245 Pa, ±0.18 psi)',
			'±10 inH₂O (±2491 Pa, ±0.36 psi)',
			'±20 inH₂O (±4982 Pa, ±0.72 psi)',
			'±30 inH₂O (±7473 Pa, ±1.08 psi)',
			'±40 inH₂O (±9964 Pa, ±1.45 psi)',
			'±50 inH₂O (±12454 Pa, ±1.81 psi)',
			'±60 inH₂O (±14945 Pa, ±2.17 psi)',
		],
	},
	{
		name: 'Pressure Sensor Superior ND015D',
		ranges: [
			'Auto Range up to ±15 psi (±103421 Pa, ±415.2 inH₂O)',
			'±1 psi (±6895 Pa, ±27.7 inH₂O)',
			'±2 psi (±13790 Pa, ±55.4 inH₂O)',
			'±4 psi (±27579 Pa, ±110.7 inH₂O)',
			'±5 psi (±34474 Pa, ±138.4 inH₂O)',
			'±10 psi (±68948 Pa, ±276.8 inH₂O)',
			'±15 psi (±103421 Pa, ±415.2 inH₂O)',
		],
	},
];

const MODULE_LABELS = ['Sensor Module Type #1', 'Sensor Module Type #2', 'Sensor Module Type #3', 'Extended Sensor Module Type'];

function SetupFields({ data, onSave }) {
	const [draft, setDraft] = useState(null);
	const [isSaving, setIsSaving] = useState(false);
	const [saveError, setSaveError] = useState('');
	const [saved, setSaved] = useState(false);
	const setup = draft ?? data;
	const hasChanges = draft && (
		draft.terminateSlave !== data.terminateSlave || draft.terminateMaster !== data.terminateMaster ||
		draft.modules.some(({ type, range }, index) => type !== data.modules[index].type || range !== data.modules[index].range)
	);

	const updateSetup = (updated) => {
		setDraft(updated);
		setSaved(false);
		setSaveError('');
	};

	const changeModule = (index, module) => {
		updateSetup({ ...setup, modules: setup.modules.map((previous, slot) => slot === index ? module : previous) });
	};

	const save = async () => {
		setIsSaving(true);
		setSaveError('');
		try {
			await onSave(draft);
			setDraft(null);
			setSaved(true);
		} catch (error) {
			setSaveError(error.message);
		} finally {
			setIsSaving(false);
		}
	};

	return (
		<>
			<fieldset className="device-setup-termination" disabled={!setup || isSaving}>
				<legend>Terminating Resistors</legend>
				<label>
					<input type="checkbox" checked={setup?.terminateSlave ?? false}
						onChange={(event) => updateSetup({ ...setup, terminateSlave: event.target.checked })} />
					Modbus Slave
				</label>
				<label>
					<input type="checkbox" checked={setup?.terminateMaster ?? false}
						onChange={(event) => updateSetup({ ...setup, terminateMaster: event.target.checked })} />
					Modbus Master
				</label>
			</fieldset>
			<fieldset className="device-setup-modules" disabled={!setup || isSaving}>
				<legend>Sensor Modules</legend>
				{MODULE_LABELS.map((label, index) => {
					const module = setup?.modules[index];
					const type = SENSOR_TYPES[module?.type] ? module.type : 0;
					const ranges = SENSOR_TYPES[type].ranges;
					const range = ranges[module?.range] ? module.range : 0;
					return (
						<div className="device-setup-module" key={label}>
							<label htmlFor={`sensor-type-${index}`}>{label}</label>
							<select id={`sensor-type-${index}`} value={setup ? type : ''}
								onChange={(event) => changeModule(index, { type: Number(event.target.value), range: 0 })}>
								{!setup && <option value="">—</option>}
								{SENSOR_TYPES.map((sensor, value) => <option key={sensor.name} value={value}>{sensor.name}</option>)}
							</select>
							<select aria-label={`${label} range`} value={ranges.length ? range : ''} disabled={!ranges.length}
								onChange={(event) => changeModule(index, { type, range: Number(event.target.value) })}>
								{!ranges.length && <option value="">—</option>}
								{ranges.map((text, value) => <option key={text} value={value}>{text}</option>)}
							</select>
						</div>
					);
				})}
			</fieldset>
			<div className="device-setup-actions">
				<button type="button" className="device-setup-save" disabled={!hasChanges || isSaving} onClick={save}>
					{isSaving ? 'Saving…' : 'Save Device Setup'}
				</button>
				{saveError && <p className="register-read-error" role="alert">Save could not be verified. {saveError}</p>}
				{saved && <p className="device-setup-status" role="status">Saved to Rockhopper.</p>}
			</div>
		</>
	);
}

export default function DeviceSetup({ data, onSave }) {
	return (
		<div className="device-setup">
			<SetupFields key={data ? 'loaded' : 'waiting'} data={data} onSave={onSave} />
			{!data && <p className="device-setup-status" role="status">Awaiting device setup.</p>}
		</div>
	);
}
