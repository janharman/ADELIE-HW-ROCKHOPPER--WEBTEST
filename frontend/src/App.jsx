import React, { useState } from 'react';
import './App.css';
import logo from './assets/logo-ecogate.png';
import Calibration from './components/Calibration';
import ConnectionPanel from './components/ConnectionPanel';
import DeviceSetup from './components/DeviceSetup';
import RawDataPanel from './components/RawDataPanel';
import RockhopperTest from './components/RockhopperTest';
import RuntimeReadout from './components/RuntimeReadout';
import { useRockhopperCommunication } from './modbus/useRockhopperCommunication';

const RUNTIME_TAB = 'Runtime Data';
const DEVICE_SETUP_TAB = 'Device Setup';
const TEST_TAB = 'Test Interface';
const CALIBRATION_TAB = 'Calibration';
const TABS = [RUNTIME_TAB, CALIBRATION_TAB, TEST_TAB, DEVICE_SETUP_TAB];

function App() {
	const [activeTab, setActiveTab] = useState(RUNTIME_TAB);
	const readMode = activeTab === TEST_TAB ? 'test' : activeTab === RUNTIME_TAB ? 'runtime'
		: activeTab === DEVICE_SETUP_TAB ? 'setup' : 'calibration';
	const {
		address, deviceSetup, firmwareInfo, isConnected, isPolling, lastFirmwareInfo, lastResponse, readError, runtimeData, serialRef,
		accessCalibration, changeModbusAddress, handleConnectionChange, pausePollingForOutputTest, saveDeviceSetup,
		setLastResponse, togglePolling, writeOutputCoils,
	} = useRockhopperCommunication(readMode);
	const calibrationReady = isConnected && Boolean(firmwareInfo);

	return (
		<div className="app-container">
			<header className="app-main-header">
				<div className="header-content">
					<div className="logo-container">
						<div className="logo-wrapper">
							<img src={logo} alt="Ecogate" className="company-logo" />
						</div>
					</div>
					<h1>ADÉLIE Rockhopper - Dust Collector Interface</h1>
					<div className="header-spacer"></div>
				</div>
			</header>

			<main className="main-dashboard-grid">
				<aside className="left-panel">
					<ConnectionPanel
						address={address} firmwareInfo={firmwareInfo} lastFirmwareInfo={lastFirmwareInfo} isConnected={isConnected}
						isPolling={isPolling} readError={readError} serialRef={serialRef}
						onAddressChange={changeModbusAddress} onConnectionChange={handleConnectionChange}
						onResponse={setLastResponse} onTogglePolling={togglePolling}
						showMessages={activeTab !== TEST_TAB}
					/>
					<RawDataPanel bytes={lastResponse} />
				</aside>

				<section className="right-panel">
					<div className="tab-bar">
						{TABS.map(tab => (
							<button
								key={tab}
								className={activeTab === tab ? 'tab-btn active' : 'tab-btn'}
								onClick={() => setActiveTab(tab)}
							>
								{tab}
							</button>
						))}
					</div>

					<div className="tab-container">
						{activeTab === RUNTIME_TAB && <RuntimeReadout data={runtimeData} />}
						<div hidden={activeTab !== TEST_TAB}>
							<RockhopperTest address={address} firmwareInfo={firmwareInfo} runtimeData={runtimeData} deviceSetup={deviceSetup}
								isActive={activeTab === TEST_TAB} isConnected={isConnected} isPolling={isPolling} readError={readError}
								writeOutputCoils={writeOutputCoils} pausePollingForOutputTest={pausePollingForOutputTest}
								onAccessCalibration={accessCalibration} />
						</div>
						{activeTab === DEVICE_SETUP_TAB && <DeviceSetup data={deviceSetup} onSave={saveDeviceSetup} />}
						{activeTab === CALIBRATION_TAB && (
							<Calibration key={`${address}-${calibrationReady}`} ready={calibrationReady}
								onAccess={accessCalibration} runtimeData={runtimeData} />
						)}
					</div>
				</section>
			</main>

			<footer className="app-footer">
				ADÉLIE Rockhopper | Ecogate Inc. @ {__BUILD_DATE__}
			</footer>
		</div>
	);
}

export default App;
