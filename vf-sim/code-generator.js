export { generateCode };
import { getTrainData } from "./interface.js";

let tabs;

function generateTabs() {
	if (tabs <= 0) return "";
	return "\t".repeat(tabs);
} 

function tabLines(lines) {
	return lines.split("\n").map(line => {
		if (line.trim().length == 0) return "";
		return generateTabs() + line;
	}).join("\n")
}

const preCode = `#include <Arduino.h>
#include <math.h>

enum modes {
	OFF,
	ASYNC,
	SYNC,
	SYNC_OFFSET,
	SHEPWM
};

modes switchingMode = ASYNC;

float Sine1 = 0;
float Sine2 = 0;
float Sine3 = 0;

unsigned int deadTime = 1;

int asyncMode = 1;
float PWMfreq = 400; 
float sineFreq = 0;
float power = 0;
float throttle = 0;
float sineFreqTime;
unsigned long sineFreqTimeInt;

float noOfSwitches = 12;

float tau;
float offset120deg;
float offset240deg;

float repeatInterval;
unsigned long repeatIntervalInt;
int potVal;

float PWMfreqTime;
unsigned long PWMfreqTimeInt;

float completion = 0;
unsigned long prevTime = 0;
unsigned long prevThrottleTime = 0;
unsigned long microsec = 0;
unsigned long pulseStartTime = 0;

int high1;
int high2;
int high3;
int low1;
int low2;
int low3;

float syncOffset1;
float syncOffset2;
float syncOffset3;

int analogueStick = 18;
int button = 17;
float ADCSteps = (1 << 10) - 1;
float analogueStickZero;

int highMask;
int lowMask;
int fullMask;
int otherBits;

int itteration = 0;

void setup() {
	tau = PI * 2;
	offset120deg = tau * 1/3;
	offset240deg = tau * 2/3;

	otherBits = 0xFF & ~fullMask;

	high1  = 1 << digitalPinToBspPin(2); // Digital 2
	high2  = 1 << digitalPinToBspPin(3); // Digital 3
	high3  = 1 << digitalPinToBspPin(4); // Digital 4
	low1   = 1 << digitalPinToBspPin(5); // Digital 5
	low2   = 1 << digitalPinToBspPin(6); // Digital 6
	low3   = 1 << digitalPinToBspPin(7); // Digital 7
		
	int enable = 1 << digitalPinToBspPin(19); // Analogue 5

	highMask = high1 | high2 | high3;
	lowMask = low1 | low2 | low3;

	fullMask = highMask | lowMask;

	R_PORT1->PDR  |= fullMask | enable; // set all pins as output pins
	R_PORT1->PORR |= fullMask | enable; // set all pins to off
		
	sineFreqTime = 1000000.0f / sineFreq;
	sineFreqTimeInt = (unsigned long)sineFreqTime;
	PWMfreqTime = 1000000.0f / PWMfreq;
	PWMfreqTimeInt = (unsigned long)PWMfreqTime;

	repeatInterval = 5000.0f;
	repeatIntervalInt = (unsigned long)(repeatInterval * tau);

	analogueStickZero = (float)analogRead(analogueStick) / ADCSteps ;

	delay(100);

	R_PORT1->POSR |= enable; // pin for relay connecting mains

	delay(100);
}

`;

const prePulsingCode = `
void loop() {
	unsigned long rawMicroSec = micros();
	microsec += rawMicroSec - prevTime;
	if (microsec > sineFreqTimeInt) microsec %= sineFreqTimeInt;
	completion = (float)(microsec) / sineFreqTime;
	prevTime = rawMicroSec;
	float absSineFreq = abs(sineFreq);

	// Swap one of the phases to change direction
	if (sineFreq > 0.01f) {
		Sine1 = sin(completion * tau);
		Sine2 = sin(completion * tau + offset120deg);
		Sine3 = sin(completion * tau + offset240deg);
		syncOffset1 = 0;
		syncOffset2 = 2/3;
		syncOffset3 = 4/3;
	} else if (sineFreq < -0.01f) {
		Sine1 = sin(completion * tau + offset120deg) ;
		Sine2 = sin(completion * tau);
		Sine3 = sin(completion * tau + offset240deg);
		syncOffset1 = 2/3;
		syncOffset2 = 0;
		syncOffset3 = 4/3;
	} else {
		Sine1 = 0.0f;
		Sine2 = 0.0f;
		Sine3 = 0.0f;
	}

	int mask;

	switch (switchingMode)
	{
		case SYNC:
		{
			float triangleSync = abs(fmod(noOfSwitches * completion, 2.0f) - 1);

			int pattern1 = Sine1 > 0 ? high1 : low1;
			int pattern2 = Sine2 > 0 ? high2 : low2;
			int pattern3 = Sine3 > 0 ? high3 : low3;

			int mask1 = abs(Sine1 * power) > triangleSync ? pattern1 : 0;
			int mask2 = abs(Sine2 * power) > triangleSync ? pattern2 : 0;
			int mask3 = abs(Sine3 * power) > triangleSync ? pattern3 : 0;

			mask = mask1 | mask2 | mask3;
			break;
		}
		case SYNC_OFFSET:
		{
			float triangleSync1 = abs(fmod(noOfSwitches * completion + syncOffset1, 2.0f) - 1);
			float triangleSync2 = abs(fmod(noOfSwitches * completion + syncOffset2, 2.0f) - 1);
			float triangleSync3 = abs(fmod(noOfSwitches * completion + syncOffset3, 2.0f) - 1);

			int pattern1 = Sine1 > 0 ? high1 : low1;
			int pattern2 = Sine2 > 0 ? high2 : low2;
			int pattern3 = Sine3 > 0 ? high3 : low3;

			int mask1 = abs(Sine1 * power) > triangleSync1 ? pattern1 : 0;
			int mask2 = abs(Sine2 * power) > triangleSync2 ? pattern2 : 0;
			int mask3 = abs(Sine3 * power) > triangleSync3 ? pattern3 : 0;

			mask = mask1 | mask2 | mask3;
			break;
		}
		case ASYNC:
		{
			if (rawMicroSec - pulseStartTime >= PWMfreqTimeInt) {
`;

const endPulsingCode = `
				PWMfreqTime = 1000000.0f / PWMfreq;
				PWMfreqTimeInt = (unsigned long)PWMfreqTime;
				pulseStartTime = rawMicroSec;
			}
			if (pulseStartTime > rawMicroSec + PWMfreqTimeInt) {
				pulseStartTime = 0;
			}

			float curTime = fmod(rawMicroSec - pulseStartTime, PWMfreqTime);
			float triangleSync = abs(fmod(curTime / PWMfreqTime * 2, 2.0f) - 1);

			int mask1 = (Sine1 > 0 ? high1 : low1);
			int mask2 = (Sine2 > 0 ? high2 : low2);
			int mask3 = (Sine3 > 0 ? high3 : low3);
			
			mask = ((abs(Sine1 * power) > triangleSync) ? mask1 : 0)
				 | ((abs(Sine2 * power) > triangleSync) ? mask2 : 0)
				 | ((abs(Sine3 * power) > triangleSync) ? mask3 : 0);
			break;
		}
		default:
		{
			delayMicroseconds(deadTime);
			mask = 0;
			break;
		}
	}

	R_PORT1->PORR |= ~mask & fullMask; // turn off reverse
	delayMicroseconds(deadTime);
	R_PORT1->POSR |= mask;

`;

function generateCode() {
	let frequencies = ``;
	let ifStatements = ``;
	let asyncModes = [];
	let switchStatement = ``;
	const parsedTrain = getTrainData();
	let idx = 0;
	let frequenciesVariableIdx = 0;
	const poleRatio = 1;

	tabs = 1;

	for (const pulsing of parsedTrain.pulsing) {
		if (++idx >= parsedTrain.pulsing.length) {
			ifStatements += generateTabs() + `{\n`; 
		} else {
			if (idx == 0) ifStatements += generateTabs();
			ifStatements += `if (absSineFreq < (float)(${pulsing.max_motor_frequency * poleRatio})) {\n`;
		}

		tabs += 1;

		function interpolateValue(value) {
			if (typeof value == "number") return `${value}`;
			return `(float)((absSineFreq - ${pulsing.min_motor_frequency})`
				 + ` / ${pulsing.max_motor_frequency - pulsing.min_motor_frequency}`
				 + ` * ${value.end - value.start} + ${value.start})`
		}

		if (pulsing.mode.startsWith("ASYNC")) {
			if (pulsing.mode != "ASYNC-STEP") {
				ifStatements += generateTabs() + `switchingMode = ASYNC;\n`
							 +  generateTabs() + `asyncMode = ${asyncModes.length + 1};\n`;
			}
			let PWMfreq = null;
			switch (pulsing.mode) {
				case "ASYNC":
					{
						PWMfreq = `PWMfreq = (float)(${interpolateValue(pulsing.carrier_frequency)});\n`;
						break;
					}
				case "ASYNC-STEP":
					{
						const len = pulsing.carrier_frequencies.length;
						frequencies += `float frequencies${++frequenciesVariableIdx}[] = {${pulsing.carrier_frequencies.join(", ")}};\n\n`;
						ifStatements += generateTabs() + `switchingMode = ASYNC;\n`
									 +  generateTabs() + `PWMfreq = frequencies${frequenciesVariableIdx}[min(${len}, (int)((absSineFreq - ${pulsing.min_motor_frequency})`
													   + ` / ${pulsing.max_motor_frequency - pulsing.min_motor_frequency} * (float)(${len})))];\n`
									 +  generateTabs() + `asyncMode = 0;\n`;				   
						break;
					}
				case "ASYNC-SWEEP":
					{
						const scalar = (pulsing.max_carrier_frequency - pulsing.min_carrier_frequency)
						/ (pulsing.max_motor_frequency - pulsing.min_motor_frequency);
						PWMfreq = `PWMfreq = min(max(absSineFreq * ${scalar} + ${pulsing.min_carrier_frequency - scalar * pulsing.min_motor_frequency}, `
								+ `${pulsing.min_carrier_frequency}), ${pulsing.max_carrier_frequency});\n`;
						break;
					}
				case "ASYNC-OSCILLATING":
					{
						let oscillation = ``;

						let min = interpolateValue(pulsing.min_carrier_frequency);
						let max = interpolateValue(pulsing.max_carrier_frequency);

						switch (pulsing.oscillation_mode) {
							case "TRIANGLE":
								oscillation = generateTabs() + `float factor = timeFactor >= 0.5f ? 2.0f - 2.0f * timeFactor : 2.0f * timeFactor;\n`
											+ generateTabs() + `PWMfreq = (float)((${max} - ${min}) `
															 +  `* factor + ${min});`;
								break;
							case "SAW-RISING":
								oscillation = generateTabs() + `PWMfreq = (float)((${max} - ${min}) `
															 + `* timeFactor + ${min});`;
								break;
							case "SAW-FALLING":
								oscillation = generateTabs() + `PWMfreq = (float)((${max} - ${min}) `
															 + `* (1.0f - timeFactor) + ${min});`;
								break;
							case "SINE":
								oscillation = generateTabs() + `float factor = sin(timeFactor * tau) / 2.0f + 0.5f;\n\t`
															 + `PWMfreq = (float)((${max} - ${min}) `
															 + `* factor + ${min});`;
								break;
							case "SQUARE":
								oscillation = generateTabs() +  `PWMfreq = timeFactor <= 0.5f ? ${min} : ${max};`;
								break;
						}

						PWMfreq = `float timeFactor = (float)(rawMicroSec % `
								+ `${Math.floor(1_000_000 / pulsing.oscillation_frequency)}ul) `
								+ `/ ${(1_000_000 / pulsing.oscillation_frequency).toFixed(2)}f;\n`
								+ `${oscillation}\n`
						break;
					}
			}
			if (PWMfreq != null) asyncModes.push(PWMfreq);
		} else {
			switch (pulsing.mode) {
				case "SYNC":
					{
						ifStatements += generateTabs() + `switchingMode = SYNC${pulsing.pulses == 1 ? "_OFFSET" : ""};\n`
									 +  generateTabs() + `noOfSwitches = ${Math.floor(pulsing.pulses * 4)};\n`;
						break;
					}
				case "AUTO-SYNC":
					{
						let offset = (pulsing.min_pulses & 1) && (pulsing.pulse_step & 1) == 0;
						ifStatements += generateTabs() + `switchingMode = SYNC;\n`
									 +  generateTabs() + `int calculatedPulseCount = (int)(${interpolateValue(pulsing.max_switching_frequency)}`
													   + ` / (absSineFreq * ${2 * pulsing.pulse_step})${offset ? " + 1" : ""}) * ${pulsing.pulse_step}`
													   + ` - ${offset ? " - 1" : ""};\n`
									 +  generateTabs() + `if (calculatedPulseCount > ${pulsing.max_pulses}) calculatedPulseCount -= ${pulsing.pulse_step};\n`
									 +  generateTabs() + `noOfSwitches = min(${Math.floor(pulsing.max_pulses * 4)},`
													   + ` max(${Math.floor(pulsing.min_pulses * 4)}, calculatedPulseCount * 4));\n`;
						break;
					}
			}
		}

		tabs -= 1;

		if (idx < parsedTrain.pulsing.length) {
			ifStatements += generateTabs() + `} else `;
		} else {
			ifStatements += generateTabs() + `}\n`;
		}
	}

	if (asyncModes.length > 0) {
		tabs = 4;
		switchStatement = generateTabs() + `switch (asyncMode)\n`
						+ generateTabs() + `{\n`;
		++tabs;
		let idx = 0;
		for (const asyncMode of asyncModes) {
			switchStatement += generateTabs() + `case ${++idx}:\n`
							+  generateTabs() + `{\n`
			++tabs;
			switchStatement += tabLines(asyncMode);
			switchStatement += generateTabs() + "break;\n";
			--tabs;
			switchStatement += generateTabs() + `}\n`
		}
		switchStatement += generateTabs() + `default:\n`
						+  generateTabs() + `\tbreak;\n`
		--tabs;
		switchStatement += generateTabs() + `}\n`;
	}

	tabs = 1;

	const minPower = parsedTrain.controls?.min_power ?? 0.3;
	const maxPower = parsedTrain.controls?.max_power ?? 1;
	const peakPoint = (parsedTrain.controls?.peak_point ?? 20) / parsedTrain.speed_per_motor_hz
	const selectionCode = tabLines(`if ((itteration % 101) == 0) {
	if (prevThrottleTime > rawMicroSec) prevThrottleTime = 0;
	float delta = (float)(rawMicroSec - prevThrottleTime) / 1000000.0f;
	sineFreq += throttle * delta;
	absSineFreq = abs(sineFreq);
	power = max(${minPower}, min(${maxPower}, absSineFreq / ${peakPoint}));

	${ifStatements}

	sineFreqTime = 1000000.0f / absSineFreq;
	sineFreqTimeInt = (unsigned long)sineFreqTime;
	prevThrottleTime = rawMicroSec;\n}`);

	const acceleration = (parsedTrain.controls.acceleration ?? 5) * parsedTrain.speed_per_motor_hz;	
	const endCode =`
	if (++itteration > 1000) {
		itteration = 0;
		float analogueVal = ((float)analogRead(analogueStick) / ADCSteps - analogueStickZero) * 2.0f; // -1 to 1
		if (abs(analogueVal) > 0.05f) {
			throttle = analogueVal * ${acceleration}; // Hz / sec 
		} else {
			throttle = 0;
		}
	}
}`;

	const code = `${preCode}${frequencies}${prePulsingCode}${switchStatement}${endPulsingCode}${selectionCode}${endCode}`;
	return code;
}