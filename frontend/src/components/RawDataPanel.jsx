import React from 'react';
import './RawDataPanel.css';

export default function RawDataPanel({ bytes }) {
	return (
		<section className="panel-section raw-data-panel">
			<h2 className="section-title">
				Raw data <span className="data-len-tag">{bytes.length} bytes</span>
			</h2>
			<div className="div-raw-rec-data-container">
				{bytes.length > 0 ? (
					Array.from({ length: Math.ceil(bytes.length / 16) }, (_, i) =>
						bytes.slice(i * 16, i * 16 + 16)
					).map((row, rowIndex) => (
						<div key={rowIndex} className="hex-row">
							<span className="hex-offset">{(rowIndex * 16).toString(16).toUpperCase().padStart(4, '0')}: </span>
							{row.map((b, byteIndex) => (
								<span key={byteIndex} className="hex-byte">
									{b.toString(16).toUpperCase().padStart(2, '0')}
								</span>
							))}
						</div>
					))
				) : (
					<div className="no-data-msg">--- NO DATA RECEIVED ---</div>
				)}
			</div>
		</section>
	);
}
