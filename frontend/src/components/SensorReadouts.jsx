import React from 'react';
import './SensorReadouts.css';

export default function SensorReadouts({ readings, unavailableMask = 0, warningMask = 0, warningTitle }) {
	return (
		<dl className="sensor-readouts">
			{readings.map(({ label, unit, value }, index) => {
				const channelBit = 1 << index;
				const hasWarning = Boolean(warningMask & channelBit);
				const readingAvailable = value != null && !(unavailableMask & channelBit);
				return (
					<div key={label}>
						<dt>{label}</dt>
						<dd className="sensor-value" data-warning={hasWarning} title={hasWarning ? warningTitle : undefined}>
							<span>{readingAvailable ? value : '---'}</span>
							<span className="sensor-unit">{unit}</span>
						</dd>
					</div>
				);
			})}
		</dl>
	);
}
