import React from 'react';
import SerialManager from './SerialManager';
import './ConnectionPanel.css';

const hexDword = (value) => `0x${value.toString(16).toUpperCase().padStart(8, '0')}`;

function firmwareInfoLabel(firmwareInfo, label, field) {
	if (!firmwareInfo) return '—';
	const { info, infoTruncated } = firmwareInfo;
	const lines = info.split('\n');
	if (infoTruncated) lines.pop();
	const prefix = `${label}: `;
	return lines.find((line) => line.startsWith(prefix))?.slice(prefix.length).trim() || hexDword(firmwareInfo[field]);
}

export default function ConnectionPanel({
	address, firmwareInfo, lastFirmwareInfo, isConnected, isPolling, readError, serialRef,
	onAddressChange, onConnectionChange, onResponse, onTogglePolling, showMessages = true,
}) {
	const readoutInfo = firmwareInfo ?? lastFirmwareInfo;
	const showingLastDevice = !firmwareInfo && Boolean(readoutInfo);
	const saveModbusAddress = ({ currentTarget: input }) => {
		input.value = String(onAddressChange(input.valueAsNumber));
	};

	return (
		<section className="panel-section">
			<div className="section-header-with-icon">
				<h2 className="section-title">Connection</h2>
			</div>
			<div className="comm-group">
				<SerialManager ref={serialRef} onConnectionChange={onConnectionChange} onResponse={onResponse} />
				<p className="connection-settings">Modbus RTU · 19200 baud · 8N2</p>
				<button type="button" className="button-start-comm" onClick={onTogglePolling}
					disabled={!isConnected}>
					{isPolling ? 'Stop Reading' : 'Start Reading'}
				</button>
				<div className="modbus-address">
					<label htmlFor="modbus-address">Modbus Address</label>
					<input id="modbus-address" type="number" min="1" max="253" step="1"
						defaultValue={address} onBlur={saveModbusAddress}
						onKeyDown={(event) => {
							if (event.key === 'Enter') event.currentTarget.blur();
						}} />
				</div>
			</div>
			{showMessages && isPolling && !firmwareInfo && <p role="status">Waiting for firmware information.</p>}
			{showMessages && readError && <p className="register-read-error" role="alert">{readError}{isPolling && !firmwareInfo ? ' · Retrying' : ''}</p>}
			<dl className="readout-fields firmware-readout" data-loaded={Boolean(firmwareInfo)}
				data-stale={showingLastDevice} title={showingLastDevice ? 'Last connected device' : undefined}>
				<dt>Serial number</dt><dd className="serial-number">{readoutInfo ? (readoutInfo.id & 0xffff) : '-'}</dd>
				<dt>HW version</dt><dd>{firmwareInfoLabel(readoutInfo, 'HW', 'hardware')}</dd>
				<dt>FW version</dt><dd>{firmwareInfoLabel(readoutInfo, 'FW', 'firmware')}</dd>
				<dt>FW date</dt><dd>{firmwareInfoLabel(readoutInfo, 'Date', 'date')}</dd>
			</dl>
			<h3 className="section-title">FW info</h3>
			<pre className="firmware-info-text" data-empty={!firmwareInfo?.info}>
				{firmwareInfo?.info || '--- NO FW INFO RECEIVED ---'}{firmwareInfo?.infoTruncated ? '…' : ''}
			</pre>
		</section>
	);
}
