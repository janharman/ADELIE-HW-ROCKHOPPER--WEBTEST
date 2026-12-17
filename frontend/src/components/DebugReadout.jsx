import React from 'react';
import { DEBUG_REGISTER_COUNT } from '../modbus/runtimeData';
import './DebugReadout.css';

export default function DebugReadout({ values }) {
	return (
		<div className="debug-readout">
			<span className="debug-title">Debug</span>
			<dl className="debug-chips">
				{Array.from({ length: DEBUG_REGISTER_COUNT }, (_, index) => {
					const value = values?.[index];
					return (
						<div key={index}>
							<dt>#{index + 1}</dt>
							<dd>{value == null ? '---' : `0x${value.toString(16).toUpperCase().padStart(4, '0')}`}</dd>
						</div>
					);
				})}
			</dl>
		</div>
	);
}
