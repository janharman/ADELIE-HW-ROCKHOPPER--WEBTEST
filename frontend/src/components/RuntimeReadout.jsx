import React from 'react';
import DebugReadout from './DebugReadout';
import RuntimeBits from './RuntimeBits';
import SensorReadouts from './SensorReadouts';
import { formatExternalPressure, PRESSURE_NOK_FIRST_BIT } from '../modbus/runtimeData';
import './RuntimeReadout.css';

const PRESSURE_RANGE_FIRST_BIT = 11;
const SUPPLY_NOK_FIRST_BIT = 9;

function channelReadings(label, unit, values) {
	return [1, 2, 3].map((channel, index) => ({ label: `${label} ${channel}`, unit, value: values?.[index] }));
}

export default function RuntimeReadout({ data }) {
	const errorBits = data?.errorBits ?? 0;
	const currentsInMilliamps = data?.currents.map((microamps) => (microamps / 1000).toFixed(2));
	const pressureReadings = [
		...channelReadings('Pressure', 'Pa', data?.pressures),
		{ label: 'External pressure', ...formatExternalPressure(data?.externalPressure) },
	];
	const climateReadings = [
		{ label: 'MCU temperature', unit: '°C', value: data?.mcuTemperature.toFixed(1) },
		{ label: 'External temperature', unit: '°C', value: data?.externalTemperature.toFixed(1) },
		{ label: 'External humidity', unit: '%', value: data?.externalHumidity.toFixed(2) },
		{ label: 'Atmospheric pressure', unit: 'kPa', value: data && (data.atmosphericPressure / 1000).toFixed(2) },
	];
	const voltageReadings = [
		{ label: '24 V supply', unit: 'V', value: data?.power24V.toFixed(2) },
		{ label: '5 V supply', unit: 'V', value: data?.power5V.toFixed(2) },
		{ label: 'Bandgap reference', unit: 'V', value: data?.bandgap.toFixed(3) },
		{ label: 'ADC reference', unit: 'V', value: data?.adcReference.toFixed(3) },
	];
	return (
		<div className="runtime-readout">
			<RuntimeBits statusBits={data?.statusBits} errorBits={data?.errorBits} />
			<SensorReadouts readings={pressureReadings}
				unavailableMask={(errorBits >> PRESSURE_NOK_FIRST_BIT) & 0x07}
				warningMask={(errorBits >> PRESSURE_RANGE_FIRST_BIT) & 0x07}
				warningTitle="Out of range" />
			<SensorReadouts readings={channelReadings('Current', 'mA', currentsInMilliamps)}
				warningMask={errorBits} warningTitle="Current sensor NOK" />
			<SensorReadouts readings={climateReadings} />
			<SensorReadouts readings={voltageReadings}
				warningMask={(errorBits >> SUPPLY_NOK_FIRST_BIT) & 0x03} warningTitle="Supply voltage NOK" />
			{!data && <p>Awaiting runtime data.</p>}
			<DebugReadout values={data?.debug} />
		</div>
	);
}
