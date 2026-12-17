import React from 'react';
import { PANEL_INPUT_STATUS } from '../modbus/runtimeData';
import './RuntimeBits.css';

const STATUS_LOW = ['Opto 1', 'Opto 2', 'Opto 3', 'Opto 4', ...PANEL_INPUT_STATUS.labels];
const STATUS_HIGH = ['Relay 1', 'Relay 2', 'Relay 3', 'Relay 4', 'Relay 5', 'Sem. G', 'Sem. O', 'Sem. R'];
const ERROR_LOW = [
	'Curr SNS #1 NOK', 'Curr SNS #2 NOK', 'Curr SNS #3 NOK',
	'Press SNS #1 NOK', 'Press SNS #2 NOK', 'Press SNS #3 NOK', 'Press SNS EXT NOK', 'Bosch SNS NOK',
];
const ERROR_HIGH = [
	'Sem. B', 'Power 24VDC NOK', 'Power 5VDC NOK',
	'Press SNS #1 RNG', 'Press SNS #2 RNG', 'Press SNS #3 RNG', 'Press SNS EXT RNG', '—',
];

function BitColumn({ title, value, firstBit, labels, tone }) {
	return (
		<section className="runtime-bit-column" data-tone={tone}>
			<h3>{title}</h3>
			<ul>
				{labels.map((label, index) => {
					const bit = firstBit + index;
					const state = value == null ? 'unavailable' : (value & (1 << bit)) ? 'on' : 'off';
					return (
						<li key={bit} className="runtime-bit-chip" data-state={state}>
							<span role="img" aria-label={`${label}, bit ${bit}: ${state}`}>{label}</span>
						</li>
					);
				})}
			</ul>
		</section>
	);
}

export default function RuntimeBits({ statusBits, errorBits }) {
	return (
		<div className="runtime-bits">
			<BitColumn title="Status Bits 0" value={statusBits} firstBit={0} labels={STATUS_LOW} tone="status" />
			<BitColumn title="Status Bits 1" value={statusBits} firstBit={8} labels={STATUS_HIGH} tone="status" />
			<BitColumn title="Error Bits 0" value={errorBits} firstBit={0} labels={ERROR_LOW} tone="error" />
			<BitColumn title="Error Bits 1" value={errorBits} firstBit={8} labels={ERROR_HIGH} tone="error" />
		</div>
	);
}
