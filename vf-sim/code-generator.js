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

const SHESwitchingAngles = {
	"1": [36.8699],
	"3": [23.6306, 38.0607, 47.8399],
	"5": [18.3488, 24.9836, 33.8216, 46.4864, 52.0461],
	"7": [15.4907, 19.3651, 27.2061, 34.6339, 39.9608, 50.3018, 54.1653],
	"9": [13.7881, 16.4146, 23.3703, 28.3392, 33.4046, 40.3724, 44.0530, 52.5265, 55.4561],
	"11": [12.2211, 13.8484, 18.8421, 27.1104, 31.0249, 45.3726, 47.9174, 54.5138, 56.6458, 80.7106, 83.9842],
	"13": [9.6520, 13.1310, 16.8229, 22.8346, 27.1692, 31.3007, 34.7734, 55.7969, 57.4444, 69.7161, 71.7958, 77.4431, 80.1275],
	"15": [4.4908, 6.3870, 14.0187, 15.9450, 18.3002, 23.5976, 27.6411, 31.5053, 34.6927, 47.2634, 49.3635, 62.9753, 64.8474, 78.0797, 80.6235],
	"17": [10.3227, 11.2851, 16.3175, 18.5834, 20.1060, 24.5566, 28.0600, 31.4767, 34.2952, 45.1767, 47.0893, 51.9312, 53.5522, 57.9338, 58.8924, 79.3640, 81.6659]
};

const preCode = `#include <Arduino.h>
#include <math.h>

enum modes {
	OFF,
	ASYNC,
	SYNC,
	SYNC_OFFSET,
	CUSTOM,
	SHEPWM
};

modes switchingMode = ASYNC;

float Sine1 = 0;
float Sine2 = 0;
float Sine3 = 0;

float *switchingAngles;
int noOfSwitchingAngles = 0;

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
		syncOffset2 = 0.33333333333f;
		syncOffset3 = 0.66666666666f;
	} else if (sineFreq < -0.01f) {
		Sine1 = sin(completion * tau + offset120deg) ;
		Sine2 = sin(completion * tau);
		Sine3 = sin(completion * tau + offset240deg);
		syncOffset1 = 0.33333333333f;
		syncOffset2 = 0;
		syncOffset3 = 0.66666666666f;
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
			float triangleSync1 = abs(fmod(noOfSwitches * completion + syncOffset1 * 2.0f, 2.0f) - 1);
			float triangleSync2 = abs(fmod(noOfSwitches * completion + syncOffset2 * 2.0f, 2.0f) - 1);
			float triangleSync3 = abs(fmod(noOfSwitches * completion + syncOffset3 * 2.0f, 2.0f) - 1);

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
		case CUSTOM:
        case SHEPWM:
        {
			float completion1 = fmod(completion + syncOffset1, 1.0f) * 2.0f;
			float completion2 = fmod(completion + syncOffset2, 1.0f) * 2.0f;
			float completion3 = fmod(completion + syncOffset3, 1.0f) * 2.0f;
			
			int mask1 = 0;
			int mask2 = 0;
			int mask3 = 0;

			if (completion1 >= 1.0f) mask1 = low1, completion1 -= 1; else mask1 = high1;
			if (completion2 >= 1.0f) mask2 = low2, completion2 -= 1; else mask2 = high2;
			if (completion3 >= 1.0f) mask3 = low3, completion3 -= 1; else mask3 = high3;

			float prevAngle = 0;

			mask = 0;

			if (absSineFreq < 0.2) break;

			for (int i = 0; i < noOfSwitchingAngles; ++i) {
				float angle = switchingAngles[i];

				if (i & 1) {
					if (completion1 >= prevAngle && completion1 <= angle) mask |= mask1;
					if (completion2 >= prevAngle && completion2 <= angle) mask |= mask2;
					if (completion3 >= prevAngle && completion3 <= angle) mask |= mask3;
				}

				prevAngle = angle;
			}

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
	const definedSHEModes = {};

	let frequenciesConstants = ``;
	let SHEConstants = ``;
	let ifStatements = ``;
	let asyncModes = [];
	let switchStatement = ``;
	const parsedTrain = getTrainData();
	let idx = 0;
	let frequenciesVariableIdx = 0;
	let customPulsingIdx = 0;
	const poleRatio = 1;

	tabs = 1;

	for (const pulsing of parsedTrain.pulsing) {
		if (++idx >= parsedTrain.pulsing.length) {
			ifStatements += `{\n`; 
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
						frequenciesConstants += `float frequencies${++frequenciesVariableIdx}[] = {${pulsing.carrier_frequencies.join(", ")}};\n\n`;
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
						PWMfreq = `PWMfreq = absSineFreq * ${scalar} + ${pulsing.min_carrier_frequency - scalar * pulsing.min_motor_frequency};\n`;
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
									 +  generateTabs() + `noOfSwitches = min(${Math.floor(pulsing.max_pulses * 4)}, `
													   + `max(${Math.floor(pulsing.min_pulses * 4)}, calculatedPulseCount * 4));\n`;
						break;
					}
				case "SHE-PWM":
					{
						const noOfSwitchingAngles = (SHESwitchingAngles[pulsing.pulses]?.length ?? 0) * 2;
						ifStatements += generateTabs() + `switchingMode = SHEPWM;\n`
									 +  generateTabs() + `noOfSwitchingAngles = ${Math.floor(noOfSwitchingAngles)};\n`
									 +  generateTabs() + `switchingAngles = SHE${pulsing.pulses};\n`;
						if (!definedSHEModes[pulsing.pulses]) {
							definedSHEModes[pulsing.pulses] = true;
						}
						break;
					}
				case "CUSTOM":
					{
						const noOfSwitchingAngles = pulsing.pulse_angles.length * 2;
						ifStatements += generateTabs() + `switchingMode = CUSTOM;\n`
									 +  generateTabs() + `noOfSwitchingAngles = ${Math.floor(noOfSwitchingAngles)};\n`
									 +  generateTabs() + `switchingAngles = custom${++customPulsingIdx};\n`;
						const angles = [];
						const switches = pulsing.pulse_angles;

						for (let i = 0; i < switches.length; ++i) {
							angles.push(switches[i] / 180);
						}
						for (let i = switches.length - 1; i >= 0; --i) {
							angles.push(1 - (switches[i] / 180));
						}
						SHEConstants += `float custom${customPulsingIdx}[] = { ${angles.join(", ")} };\n`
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

	for (const key in definedSHEModes) {
		const angles = [];

		const switches = SHESwitchingAngles[key];

		for (let i = 0; i < switches.length; ++i) {
			angles.push(switches[i] / 180);
		}
		for (let i = switches.length - 1; i >= 0; --i) {
			angles.push(1 - (switches[i] / 180));
		}
		SHEConstants += `float SHE${key}[] = { ${angles.join(", ")} };\n`
	}
	if (SHEConstants.length) SHEConstants += "\n";

	tabs = 1;

	const minPower = parsedTrain.controls?.min_power ?? 0.3;
	const maxPower = parsedTrain.controls?.max_power ?? 1;
	const peakPoint = (parsedTrain.controls?.peak_point ?? 20) * parsedTrain.speed_per_motor_hz
	const acceleration = (parsedTrain.controls.acceleration ?? 5) * parsedTrain.speed_per_motor_hz;	
	const deceleration = (parsedTrain.controls.deceleration ?? 6) * parsedTrain.speed_per_motor_hz;	
	const decelerationCutoff = parsedTrain.controls.deceleration_cutoff ?? 0;
	const topSpeed = (parsedTrain.controls?.max_speed ?? 100) * parsedTrain.speed_per_motor_hz

	const selectionCode = tabLines(`if ((itteration % 101) == 0) {
	if (prevThrottleTime > rawMicroSec) prevThrottleTime = 0;
	float delta = (float)(rawMicroSec - prevThrottleTime) / 1000000.0f;
	float sign = sineFreq >= 0 ? 1 : -1;

	if (throttle * sign > 0) {
		sineFreq += ${acceleration} * (1 - abs(sineFreq) / ${topSpeed}) * throttle * delta;
	} else {
		sineFreq += ${deceleration} * throttle * delta;
	}

	absSineFreq = abs(sineFreq);

	if (throttle * sign > 0.0f || absSineFreq > (float)(${decelerationCutoff})) {
		power = min(${maxPower}, ${minPower} + absSineFreq / ${peakPoint} * ${maxPower - minPower});
	} else {
		power = 0;
	}

	${ifStatements}

	sineFreqTime = 1000000.0f / absSineFreq;
	sineFreqTimeInt = (unsigned long)sineFreqTime;
	prevThrottleTime = rawMicroSec;\n}`);
	const endCode =`
	if (++itteration > 1000) {
		itteration = 0;
		float analogueVal = ((float)analogRead(analogueStick) / ADCSteps - analogueStickZero) * 2.0f; // -1 to 1
		if (abs(analogueVal) > 0.05f) {
			throttle = analogueVal;
		} else {
			throttle = 0;
		}
	}
}`;

	const code = `${preCode}${frequenciesConstants}${SHEConstants}${prePulsingCode}${switchStatement}${endPulsingCode}${selectionCode}${endCode}`;
	return code;
}