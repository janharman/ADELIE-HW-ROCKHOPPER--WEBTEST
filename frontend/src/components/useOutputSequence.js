import { useEffect, useRef, useState } from 'react';
import { ModbusResponseTimeout } from '../modbus/modbusProtocol';

const OUTPUT_ON_MS = 850;
const OUTPUT_OFF_MS = 250;

export function useOutputSequence(attempt, outputTest, writeOutputCoils, pausePollingForOutputTest) {
	const sequenceRef = useRef(null);
	const [progress, setProgress] = useState(null);

	useEffect(() => {
		if (!attempt || !outputTest) {
			setProgress(null);
			return;
		}
		const { start, labels } = outputTest;
		const allOff = Array(labels.length).fill(false);
		const allOutputsMask = (1 << labels.length) - 1;
		const resumePolling = pausePollingForOutputTest();
		const previous = sequenceRef.current;
		let stopped = false;
		let wake = null;
		const sequence = {
			attempt,
			stop() {
				stopped = true;
				wake?.();
				return sequence.done;
			},
		};
		sequenceRef.current = sequence;
		setProgress({ attempt, output: null, ready: false, error: '' });

		const update = (changes) => setProgress((current) =>
			sequenceRef.current === sequence && current?.attempt === attempt ? { ...current, ...changes } : current);

		const pause = (duration) => new Promise((resolve) => {
			const timer = setTimeout(() => {
				wake = null;
				resolve();
			}, duration);
			wake = () => {
				clearTimeout(timer);
				wake = null;
				resolve();
			};
		});

		sequence.done = (async () => {
			await previous?.done.catch(() => {});
			if (stopped) return;

			let needsOff = true;
			let acknowledgedOutputs = 0;
			const sendCoils = async (states, requireAcknowledgement = false) => {
				try {
					await writeOutputCoils(start, states);
					return true;
				} catch (error) {
					if (requireAcknowledgement || !(error instanceof ModbusResponseTimeout)) throw error;
					return false;
				}
			};
			const switchOff = async (requireAcknowledgement) => {
				needsOff = !(await sendCoils(allOff, requireAcknowledgement));
				update({ output: null });
			};

			try {
				await switchOff();
				if (!stopped) await pause(OUTPUT_OFF_MS);
				for (let output = 0; !stopped; output = (output + 1) % labels.length) {
					needsOff = true;
					const acknowledged = await sendCoils(allOff.map((_, index) => index === output));
					if (acknowledged) acknowledgedOutputs |= 1 << output;
					if (stopped) break;
					update({ output });
					await pause(OUTPUT_ON_MS);
					await switchOff();
					if (stopped) break;
					if (acknowledgedOutputs === allOutputsMask) update({ ready: true });
					await pause(OUTPUT_OFF_MS);
				}
			} finally {
				if (needsOff) {
					try {
						await switchOff(true);
					} catch (error) {
						throw new Error(`Outputs starting at coil ${start} did not confirm OFF. ${error.message}`);
					}
				}
			}
		})().finally(resumePolling);
		sequence.done.catch((error) => update({ output: null, ready: false, error: error.message }));
		return () => { sequence.stop(); };
	}, [attempt, outputTest, writeOutputCoils, pausePollingForOutputTest]);

	const stop = () => sequenceRef.current?.stop();
	return { progress, stop };
}
