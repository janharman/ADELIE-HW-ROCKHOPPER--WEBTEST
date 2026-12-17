import React, { useEffect, useRef, useState } from 'react';
import { CURRENT_CALIBRATION_POINTS, PRESSURE_CALIBRATION_INPUTS } from '../modbus/calibration';
import { isPressureSensorConfigured } from '../modbus/deviceSetup';
import { formatExternalPressure, getPressureReading, PANEL_INPUT_STATUS } from '../modbus/runtimeData';
import { createTestReport, downloadTestReport, formatTestReportFilename } from './testReport';
import { useOutputSequence } from './useOutputSequence';
import './TestInterface.css';
import './RockhopperTest.css';

const STEPS = [
	{ id: 'connection', label: 'Rockhopper communication' },
	{ id: 'supplies', label: 'On-Board Voltages' },
	{ id: 'opto', label: 'Opto inputs' },
	{ id: 'panelInputs', label: 'Remote and Panel Inputs' },
	{
		id: 'relays', label: 'Relay Output Test', confirmation: true,
		outputTest: { start: 0, labels: ['Relay 1', 'Relay 2', 'Relay 3', 'Relay 4', 'Relay 5'] },
	},
	{
		id: 'semaphore', label: 'Semaphore Output Test', confirmation: true,
		outputTest: { start: 16, labels: ['Green', 'Orange', 'Red', 'Buzzer'] },
	},
	{ id: 'current1', label: 'Current Input 1', currentChannel: 0, confirmation: true },
	{ id: 'current2', label: 'Current Input 2', currentChannel: 1, confirmation: true },
	{ id: 'current3', label: 'Current Input 3', currentChannel: 2, confirmation: true },
	{ id: 'display', label: 'Display Check + Button', confirmation: true },
	{ id: 'indicatorLeds', label: 'RxTx and 24VDC LED Check', confirmation: true },
	{ id: 'bosch', label: 'Bosch Sensor Check', confirmation: true },
	{ id: 'pressures', label: 'Pressure Sensors', confirmation: true },
	{ id: 'saveReport', label: 'Save Test Report', confirmation: true },
];

const BOARD_CHECKS = [
	{ label: '24VDC', field: 'power24V', unit: 'V', decimals: 1, errorBit: 1 << 9 },
	{ label: '5VDC', field: 'power5V', unit: 'V', decimals: 1, errorBit: 1 << 10 },
	{ label: 'ADC reference', chipLabel: 'ADC ref.', field: 'adcReference', unit: 'V', decimals: 3, min: 3.1, max: 3.3 },
	{ label: 'MCU temperature', chipLabel: 'MCU temp.', field: 'mcuTemperature', unit: '°C', decimals: 1, min: 25, max: 35 },
];
const SUPPLY_SETTLE_MS = 1200;
const BOSCH_SENSOR_NOK = 1 << 7;
const BOSCH_CHECKS = [
	{ field: 'externalTemperature', label: 'External Temperature', chipLabel: 'Ext. Temperature', min: 20, max: 26, unit: '°C', decimals: 1 },
	{ field: 'externalHumidity', label: 'External Humidity', chipLabel: 'Ext. Humidity', min: 20, max: 50, unit: '%', decimals: 2 },
	{ field: 'atmosphericPressure', label: 'Atmospheric Pressure', chipLabel: 'Atm. Pressure', min: 95, max: 105, unit: 'kPa', decimals: 2, divisor: 1000 },
];

const INPUT_CHECKS = {
	opto: {
		firstBit: 0,
		labels: ['IN #1', 'IN #2', 'IN #3', 'IN #4'],
	},
	panelInputs: {
		...PANEL_INPUT_STATUS,
		useInitialState: true,
	},
};
const EMPTY_INPUT_CHECK = { released: 0, passed: 0 };

function getStepState(run, id) {
	if (run?.passedSteps.includes(id)) return 'Passed';
	if (run?.step !== id) return 'Pending';
	return run.stopped ? 'Stopped' : 'In progress';
}

function getPressureReadings(sample) {
	return PRESSURE_CALIBRATION_INPUTS.map(({ pressureChannel }) => getPressureReading(sample, pressureChannel));
}

function getReportSteps(run, deviceSetup) {
	return STEPS.map(({ id, label, currentChannel, outputTest }) => {
		const stepState = getStepState(run, id);
		const state = id === 'bosch' && stepState === 'Passed' && run.boschManualPass ? 'Manual pass' : stepState;
		let readings = [];
		const inputs = INPUT_CHECKS[id];
		if (id === 'supplies') {
			readings = BOARD_CHECKS.map(({ label, unit, decimals }, index) => {
				const value = run.boardReadings?.[index]?.value;
				return [label, value == null ? null : `${value.toFixed(decimals)} ${unit}`];
			});
		} else if (inputs) {
			const seen = run.inputResults[id]?.passed;
			readings = inputs.labels.map((name, index) =>
				[name, seen == null ? null : seen & (1 << index) ? 'Verified' : 'Pending']);
		} else if (outputTest) {
			readings = outputTest.labels.map(name => [name, state === 'Passed' ? 'Confirmed' : 'Unconfirmed']);
		} else if (currentChannel != null) {
			const value = run.currentReadings[id];
			readings = [['Current', value == null ? null : `${(value / 1000).toFixed(3)} mA`]];
		} else if (id === 'pressures') {
			readings = PRESSURE_CALIBRATION_INPUTS.map(({ label: name, pressureChannel }) => {
				if (!deviceSetup) return [name, null];
				if (!isPressureSensorConfigured(deviceSetup, pressureChannel)) return [name, 'Not fitted'];
				const value = run.pressureReadings[pressureChannel];
				return [name, value == null ? null : `${value} Pa`];
			});
		} else if (id === 'bosch') {
			readings = BOSCH_CHECKS.map(({ label: name, unit, decimals }, index) => {
				const value = run.boschReadings?.[index]?.value;
				return [name, value == null ? null : `${value.toFixed(decimals)} ${unit}`];
			});
		}
		return { label, state, readings };
	});
}

function isRockhopper(firmwareInfo) {
	return /\bRockhopper\b/i.test(firmwareInfo?.info.split('\n')[0] ?? '');
}

function stepAfter(id) {
	const index = STEPS.findIndex((step) => step.id === id);
	return STEPS[index + 1]?.id ?? 'complete';
}

function enterStep(run, step) {
	const next = { ...run, step, passedSteps: run.passedSteps.filter((id) => id !== step) };
	if (step === 'supplies') return { ...next, boardReadings: null, suppliesOkSince: null };
	if (step === 'bosch') return { ...next, boschReadings: null, boschManualPass: false };
	const definition = STEPS.find(({ id }) => id === step);
	if (definition?.outputTest) return { ...next, outputAttempt: Symbol('output test') };
	if (definition?.currentChannel != null) {
		const value = run.lastSample?.currents?.[definition.currentChannel] ?? null;
		return { ...next, currentReadings: { ...run.currentReadings, [step]: value } };
	}
	if (step === 'pressures') return { ...next, pressureReadings: getPressureReadings(run.lastSample) };
	if (INPUT_CHECKS[step]) return { ...next, inputResults: { ...run.inputResults, [step]: EMPTY_INPUT_CHECK } };
	return next;
}

function completeStep(run) {
	return enterStep({ ...run, passedSteps: [...run.passedSteps, run.step] }, stepAfter(run.step));
}

function advanceRun(run, firmwareInfo, sample, receivedAt) {
	if (firmwareInfo && !isRockhopper(firmwareInfo)) {
		return { ...run, stopped: 'The device did not identify itself as a Rockhopper.' };
	}
	if (!firmwareInfo || !sample || sample === run.lastSample) return run;

	const next = { ...run, lastSample: sample };
	const { currentChannel } = STEPS.find(({ id }) => id === run.step);
	if (currentChannel != null) {
		const microamps = sample.currents?.[currentChannel];
		if (!Number.isFinite(microamps)) return next;
		return { ...next, currentReadings: { ...run.currentReadings, [run.step]: microamps } };
	}
	switch (run.step) {
		case 'pressures':
			return { ...next, pressureReadings: getPressureReadings(sample) };
		case 'connection':
		case 'supplies': {
			const boardReadings = BOARD_CHECKS.map(({ field, errorBit, min, max }) => {
				const value = sample[field];
				const available = Number.isFinite(value);
				const inRange = errorBit == null ? value >= min && value <= max : (sample.errorBits & errorBit) === 0;
				return { value: available ? value : null, passed: available && inRange };
			});
			const suppliesOkSince = boardReadings.every(({ passed }) => passed) ? run.suppliesOkSince ?? receivedAt : null;
			const stable = suppliesOkSince !== null && receivedAt - suppliesOkSince >= SUPPLY_SETTLE_MS;
			if (run.step === 'connection') return { ...completeStep(next), boardReadings, suppliesOkSince };
			const measured = { ...next, boardReadings, suppliesOkSince };
			return stable ? completeStep(measured) : measured;
		}
		case 'opto':
		case 'panelInputs': {
			const { firstBit, labels, useInitialState } = INPUT_CHECKS[run.step];
			const mask = (1 << labels.length) - 1;
			const bits = (sample.statusBits >> firstBit) & mask;
			const previous = run.inputResults[run.step];
			const baseline = useInitialState ? previous.baseline ?? bits : 0;
			const active = bits ^ baseline;
			const passed = previous.passed | (previous.released & active);
			const released = previous.released | (mask & ~active);
			const measured = { ...next, inputResults: { ...run.inputResults, [run.step]: { baseline, passed, released } } };
			return passed === mask ? completeStep(measured) : measured;
		}
		case 'bosch': {
			const sensorOk = (sample.errorBits & BOSCH_SENSOR_NOK) === 0;
			const boschReadings = BOSCH_CHECKS.map(({ field, min, max, divisor = 1 }) => {
				const value = sample[field] / divisor;
				return {
					value: Number.isFinite(value) ? value : null,
					inRange: sensorOk && Number.isFinite(value) && value >= min && value <= max,
				};
			});
			const measured = { ...next, boschReadings };
			return boschReadings.every(({ inRange }) => inRange) ? completeStep(measured) : measured;
		}
		default:
			return next;
	}
}

export default function RockhopperTest({
	address, firmwareInfo, runtimeData, deviceSetup, isActive = true, isConnected, isPolling, readError,
	writeOutputCoils, pausePollingForOutputTest, onAccessCalibration,
}) {
	const [run, setRun] = useState(null);
	const [confirmingOutput, setConfirmingOutput] = useState(null);
	const [calibratingStep, setCalibratingStep] = useState(null);
	const [calibratedReadings, setCalibratedReadings] = useState({});
	const [reportNameDraft, setReportNameDraft] = useState(null);
	const [savingReport, setSavingReport] = useState(false);
	const [reportError, setReportError] = useState('');
	const reportRequest = useRef(null);
	const running = run !== null && !run.stopped && run.step !== 'complete';
	const canStart = isActive && isConnected && isPolling && !readError;
	const selectedStep = STEPS.find(({ id }) => id === run?.step);
	const manualRetry = run?.stopped && selectedStep?.confirmation;
	const outputTest = selectedStep?.outputTest;
	const outputAttempt = running && outputTest && run.address === address && canStart && isRockhopper(firmwareInfo)
		? run.outputAttempt : null;
	const { progress: outputProgress, stop: stopOutputs } = useOutputSequence(
		outputAttempt, outputTest, writeOutputCoils, pausePollingForOutputTest,
	);
	const currentOutputProgress = outputAttempt && outputProgress?.attempt === outputAttempt ? outputProgress : null;
	const outputReady = currentOutputProgress?.ready && confirmingOutput !== outputAttempt;
	const canCalibrate = canStart && isRockhopper(firmwareInfo) && !outputAttempt && calibratingStep == null && !savingReport;
	const configuredPressureInputs = PRESSURE_CALIBRATION_INPUTS.filter(
		({ pressureChannel }) => isPressureSensorConfigured(deviceSetup, pressureChannel),
	);
	const pressureReady = Boolean(deviceSetup) && configuredPressureInputs.every(
		({ pressureChannel }) => Number.isFinite(run?.pressureReadings[pressureChannel]),
	);
	const reportFilename = reportNameDraft && reportNameDraft.address === address && reportNameDraft.firmwareInfo === firmwareInfo
		? reportNameDraft.name : firmwareInfo && selectedStep?.id === 'saveReport' ? formatTestReportFilename(firmwareInfo) : '';
	const trimmedReportFilename = reportFilename.trim();

	useEffect(() => () => reportRequest.current?.abort(), [address, firmwareInfo, isActive, run?.step]);

	useEffect(() => {
		const receivedAt = performance.now();
		setRun((current) => {
			if (!current) return current;
			if (current.address !== address || !isConnected) {
				const stopped = !isConnected ? 'The serial port was disconnected.' : 'The Modbus address changed.';
				return {
					...current, stopped, passedSteps: [], boardReadings: null, inputResults: {},
					currentReadings: {}, boschReadings: null, pressureReadings: [], calibrationChecks: [],
				};
			}
			if (current.stopped || current.step === 'complete') return current;
			if (!isActive) {
				if (current.lastSample === runtimeData && current.suppliesOkSince == null) return current;
				return { ...current, lastSample: runtimeData, suppliesOkSince: null };
			}
			if (!isPolling) return { ...current, stopped: 'Modbus reading was stopped.' };
			if (readError) return { ...current, stopped: `Communication error. ${readError}` };
			return advanceRun(current, firmwareInfo, runtimeData, receivedAt);
		});
	}, [address, firmwareInfo, runtimeData, isActive, isConnected, isPolling, readError]);

	useEffect(() => {
		if (!currentOutputProgress?.error) return;
		setRun((current) => current?.step === selectedStep.id && !current.stopped && current.outputAttempt === outputAttempt
			? { ...current, stopped: currentOutputProgress.error }
			: current);
	}, [currentOutputProgress, outputAttempt, selectedStep]);

	const startRun = (step, keepResults) => {
		if (!canStart) return;
		setReportError('');
		if (!keepResults) setReportNameDraft(null);
		setCalibratedReadings((previous) => {
			if (!keepResults) return {};
			if (!previous[step]) return previous;
			const remaining = { ...previous };
			delete remaining[step];
			return remaining;
		});
		setRun((current) => {
			const previous = keepResults && current?.address === address ? current : {
				passedSteps: [], boardReadings: null, suppliesOkSince: null, inputResults: {},
				currentReadings: {}, boschReadings: null, pressureReadings: [], calibrationChecks: [],
			};
			return enterStep({ ...previous, address, stopped: '', lastSample: runtimeData }, step);
		});
	};

	const calibrateInput = async (event, id, sensorPoint) => {
		event.stopPropagation();
		if (!canCalibrate || !running || run.step !== id) return;
		setCalibratingStep(id);
		try {
			const { measured, measurements } = await onAccessCalibration({ sensorPoint });
			if (sensorPoint.type === 'pressure') {
				const checks = configuredPressureInputs.map(({ label, pressureChannel }) => ({
					label, reference: 0, measured: measurements[pressureChannel].toFixed(0), unit: 'Pa',
				}));
				setRun((current) => current?.address === address && !current.stopped ? {
					...current, pressureReadings: measurements, calibrationChecks: [...current.calibrationChecks, ...checks],
				} : current);
				return;
			}
			const label = STEPS.find((step) => step.id === id).label;
			setRun((current) => current?.address === address ? {
				...current, currentReadings: { ...current.currentReadings, [id]: measured },
				calibrationChecks: [...current.calibrationChecks, {
					label, reference: sensorPoint.reference / 1000, measured: (measured / 1000).toFixed(3), unit: 'mA',
				}],
			} : current);
			setCalibratedReadings((previous) => ({
				...previous, [id]: { address, firmwareInfo, value: measured },
			}));
		} catch (error) {
			console.warn(`Calibration failed on ${id}:`, error.message);
		} finally {
			setCalibratingStep(null);
		}
	};

	const saveReport = async (event) => {
		event.stopPropagation();
		if (!canStart || !running || run.step !== 'saveReport' || !isRockhopper(firmwareInfo)
			|| calibratingStep != null || reportRequest.current || !trimmedReportFilename) return;
		const filename = /\.txt$/i.test(trimmedReportFilename) ? trimmedReportFilename : `${trimmedReportFilename}.txt`;
		const request = new AbortController();
		reportRequest.current = request;
		setSavingReport(true);
		setReportError('');
		try {
			const calibration = await onAccessCalibration({ readSignal: request.signal });
			request.signal.throwIfAborted();
			const completed = completeStep(run);
			downloadTestReport(createTestReport({
				address, firmwareInfo, calibration, steps: getReportSteps(completed, deviceSetup),
				calibrationChecks: run.calibrationChecks, filename,
			}));
			setRun((current) => current?.step === 'saveReport' && !current.stopped ? completeStep(current) : current);
		} catch (error) {
			if (!request.signal.aborted) setReportError(error.message);
		} finally {
			reportRequest.current = null;
			setSavingReport(false);
		}
	};

	const confirmStep = async (event, id) => {
		event.stopPropagation();
		if (!canStart || (id === 'pressures' && !pressureReady)) return;
		if (outputTest) {
			if (!outputReady) return;
			setConfirmingOutput(outputAttempt);
			try {
				await stopOutputs();
			} catch {
				// The output sequence leaves the step unconfirmed.
				return;
			} finally {
				setConfirmingOutput((current) => current === outputAttempt ? null : current);
			}
		}
		setRun((current) => {
			if (current?.step !== id || current.stopped || current.address !== address) return current;
			if (outputTest && current.outputAttempt !== outputAttempt) return current;
			if (id === 'bosch') {
				if (!current.boschReadings) return current;
				return completeStep({ ...current, boschManualPass: true });
			}
			return completeStep(current);
		});
	};

	return (
		<section className="rockhopper-test" aria-label="Rockhopper hardware test">
			<div className="rockhopper-test-toolbar">
				<h2>Hardware Test</h2>
				{running ? (
					<button type="button" onClick={() => setRun((current) => ({ ...current, stopped: 'Stopped by operator.' }))}>
						Stop Test
					</button>
				) : (
					<button type="button" onClick={() => startRun(manualRetry ? selectedStep.id : STEPS[0].id, Boolean(manualRetry))}
						disabled={!canStart}>
						{manualRetry ? 'Retry Step' : run ? 'Run Again' : 'Start Test'}
					</button>
				)}
			</div>
			<ol className={canStart ? 'rockhopper-test-steps selectable' : 'rockhopper-test-steps'}>
				{STEPS.map(({ id, label, confirmation, outputTest, currentChannel }) => {
					const selected = run?.step === id;
					const active = running && selected;
					const current = active || (selected && confirmation);
					const passed = run?.passedSteps.includes(id);
					const state = getStepState(run, id);
					const inputCheck = INPUT_CHECKS[id];
					const inputResult = run?.inputResults[id] ?? EMPTY_INPUT_CHECK;
					const calibrated = calibratedReadings[id];
					const calibratedValue = calibrated?.address === address && calibrated.firmwareInfo === firmwareInfo
						? calibrated.value : null;
					const currentReading = run?.currentReadings[id] ?? calibratedValue;
					return (
						<li key={id} data-state={state} aria-current={current ? 'step' : undefined}
							onClick={() => startRun(id, true)}>
							<div className="rockhopper-test-step-heading">
								<div className="rockhopper-test-step-title">
									<span className="rockhopper-test-step-led" role="img" aria-label={state} />
									<button type="button" className="rockhopper-test-step-select" disabled={!canStart}>{label}</button>
								</div>
								{id === 'supplies' && (
									<div className="opto-visual rockhopper-test-chips">
										{BOARD_CHECKS.map(({ label, chipLabel = label, unit, decimals }, index) => {
											const { value, passed } = run?.boardReadings?.[index] ?? {};
											return (
												<output key={label}
													className={`opto-dot rockhopper-test-voltage-chip ${value == null ? '' : passed ? 'triggered' : 'fault'}`}
													aria-label={`${label} ${value == null ? 'unavailable' : passed ? 'OK' : 'NOK'}`}>
													<span>{chipLabel}</span>
													<span>{value == null ? '---' : `${value.toFixed(decimals)} ${unit}`}</span>
												</output>
											);
										})}
									</div>
								)}
								{currentChannel != null && (
									<div className="opto-visual rockhopper-test-chips rockhopper-test-calibration-controls"
										aria-busy={calibratingStep === id}>
										{active && CURRENT_CALIBRATION_POINTS.map((reference) => (
											<button key={reference} type="button" className="device-setup-save" disabled={!canCalibrate}
												onClick={(event) => calibrateInput(event, id, { type: 'current', channel: currentChannel, reference })}>
												Calibrate {reference / 1000} mA
											</button>
										))}
										<output className={`opto-dot rockhopper-test-reading-chip${passed ? ' triggered' : ''}`}>
											{currentReading == null ? '---' : `${(currentReading / 1000).toFixed(3)} mA`}
										</output>
									</div>
								)}
								{id === 'pressures' && (
									<div className="opto-visual rockhopper-test-chips rockhopper-test-calibration-controls rockhopper-test-pressure-controls"
										aria-busy={calibratingStep === id}>
										{PRESSURE_CALIBRATION_INPUTS.map(({ label: sensorLabel, pressureChannel }) => {
											const configured = isPressureSensorConfigured(deviceSetup, pressureChannel);
											const notFitted = Boolean(deviceSetup) && !configured;
											const pressure = configured ? run?.pressureReadings[pressureChannel] : null;
											const { value, unit } = pressureChannel === 3
												? formatExternalPressure(pressure) : { value: pressure, unit: 'Pa' };
											const description = notFitted ? `${sensorLabel}: not fitted` : sensorLabel;
											return (
												<output key={pressureChannel} aria-label={description} title={description}
													data-not-fitted={notFitted}
													className={`opto-dot rockhopper-test-reading-chip${passed && configured ? ' triggered' : ''}`}>
													{notFitted ? '\u00A0' : value == null ? '---' : `${value} ${unit}`}
												</output>
											);
										})}
										{active && configuredPressureInputs.length > 0 && (
											<button type="button" className="device-setup-save" disabled={!canCalibrate || !pressureReady}
												onClick={(event) => calibrateInput(event, id, { type: 'pressure' })}>
												Calibrate 0 Pa
											</button>
										)}
									</div>
								)}
								{id === 'bosch' && (
									<div className="opto-visual rockhopper-test-chips">
										{BOSCH_CHECKS.map(({ field, label, chipLabel, unit, decimals }, index) => {
											const reading = run?.boschReadings?.[index];
											return (
												<output key={field} aria-label={label}
													className={`opto-dot rockhopper-test-reading-chip rockhopper-test-bosch-chip${reading?.inRange ? ' triggered' : ''}`}>
													<span>{chipLabel}</span>
													<span>{reading?.value == null ? '---' : `${reading.value.toFixed(decimals)} ${unit}`}</span>
												</output>
											);
										})}
									</div>
								)}
								{inputCheck && (
									<div className="opto-visual rockhopper-test-chips">
										{inputCheck.labels.map((input, index) => {
											const mask = 1 << index;
											const passed = Boolean(inputResult.passed & mask);
											const inputState = passed ? 'Passed' : 'Pending';
											return (
												<div key={input} className={passed ? 'opto-dot triggered' : 'opto-dot'}
													role="img" aria-label={`${input}, ${inputState}`}>
													{input}
												</div>
											);
										})}
									</div>
								)}
								{outputTest && (
									<div className={`opto-visual rockhopper-test-chips ${id === 'relays' ? 'rockhopper-test-relays' : ''}`}>
										{outputTest.labels.map((output, index) => {
											const energized = active && currentOutputProgress?.output === index;
											return (
												<div key={output} className={energized ? 'opto-dot triggered' : 'opto-dot'}
													data-color={id === 'semaphore' ? output.toLowerCase() : undefined}
													role="img" aria-label={`${output}, ${energized ? 'ON command sent' : 'Inactive'}`}>
													{output}
												</div>
											);
										})}
									</div>
								)}
								{selected && id === 'saveReport' && (
									<div className="rockhopper-test-chips rockhopper-test-report-controls"
										onClick={(event) => event.stopPropagation()}>
										<input type="text" aria-label="Report filename" spellCheck={false}
											value={reportFilename} disabled={savingReport}
											onChange={(event) => setReportNameDraft({ address, firmwareInfo, name: event.target.value })} />
										<button type="button" onClick={saveReport} title={reportError || undefined}
											disabled={!active || !canStart || !isRockhopper(firmwareInfo) || savingReport
												|| calibratingStep != null || !trimmedReportFilename}>
											{savingReport ? 'Saving…' : reportError ? 'Retry Save' : 'Save Report'}
										</button>
									</div>
								)}
								{selected && confirmation && id !== 'saveReport' && (
									<button type="button" className="compact-ok-btn rockhopper-test-next"
										onClick={(event) => confirmStep(event, id)}
										disabled={!active || !canStart || (outputTest && !outputReady) || calibratingStep === id
											|| (id === 'bosch' && !run.boschReadings) || (id === 'pressures' && !pressureReady)}>
										NEXT
									</button>
								)}
							</div>
						</li>
					);
				})}
			</ol>
		</section>
	);
}
