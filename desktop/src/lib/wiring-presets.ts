import type { Board, Side } from './wiring-format.ts';

interface Preset { name: string; width: number; pins: Partial<Record<Side, string>>; notes?: string; color?: string; i2cAddress?: string } // comma-separated names, in order

// Pin names follow each board's common silkscreen. Clone boards differ, so check yours and edit pins as needed.
export const PRESETS: Preset[] = [
  { name: 'Arduino Nano', width: 170, pins: {
    left: 'D13,3V3,REF,A0,A1,A2,A3,A4,A5,A6,A7,5V,RST,GND,VIN',
    right: 'D12,D11,D10,D9,D8,D7,D6,D5,D4,D3,D2,GND,RST,RX0,TX1' } },
  { name: 'ESP32 DevKit V1 (30-pin)', width: 190, pins: {
    left: 'EN,GPIO36 (VP),GPIO39 (VN),GPIO34,GPIO35,GPIO32,GPIO33,GPIO25,GPIO26,GPIO27,GPIO14,GPIO12,GPIO13,GND,VIN',
    right: 'GPIO23,GPIO22,GPIO1 (TX0),GPIO3 (RX0),GPIO21,GPIO19,GPIO18,GPIO5,GPIO17 (TX2),GPIO16 (RX2),GPIO4,GPIO2,GPIO15,GND,3V3' } },
  { name: 'ESP32-S3 DevKitC-1 (44-pin)', width: 190, notes: 'Pin order follows Espressif ESP32-S3-DevKitC-1 v1.1. GPIO38 drives the RGB LED on v1.1; older v1.0 boards use GPIO48. Check your board revision and module variant before wiring.', pins: {
    left: '3V3,3V3,RST,GPIO4,GPIO5,GPIO6,GPIO7,GPIO15,GPIO16,GPIO17,GPIO18,GPIO8,GPIO3,GPIO46,GPIO9,GPIO10,GPIO11,GPIO12,GPIO13,GPIO14,5V,GND',
    right: 'GND,GPIO43 (TX0),GPIO44 (RX0),GPIO1,GPIO2,GPIO42,GPIO41,GPIO40,GPIO39,GPIO38,GPIO37,GPIO36,GPIO35,GPIO0,GPIO45,GPIO48,GPIO47,GPIO21,GPIO20,GPIO19,GND,GND' } },
  { name: 'Raspberry Pi Pico', width: 170, pins: {
    left: 'GP0,GP1,GND,GP2,GP3,GP4,GP5,GND,GP6,GP7,GP8,GP9,GND,GP10,GP11,GP12,GP13,GND,GP14,GP15',
    right: 'VBUS,VSYS,GND,3V3_EN,3V3,ADC_VREF,GP28,AGND,GP27,GP26,RUN,GP22,GND,GP21,GP20,GP19,GP18,GND,GP17,GP16' } },
  { name: 'ESP8266 NodeMCU', width: 170, pins: {
    left: 'A0,GND,VUSB,SD3,SD2,SD1,CMD,SD0,CLK,GND,3V3,EN,RST,GND,VIN',
    right: 'D0,D1,D2,D3,D4,3V3,GND,D5,D6,D7,D8,RX,TX,GND,3V3' } },
  { name: 'Raspberry Pi (40-pin header)', width: 220, pins: {
    left: '3V3,GPIO2 (SDA),GPIO3 (SCL),GPIO4,GND,GPIO17,GPIO27,GPIO22,3V3,GPIO10 (MOSI),GPIO9 (MISO),GPIO11 (SCLK),GND,ID_SD,GPIO5,GPIO6,GPIO13,GPIO19,GPIO26,GND',
    right: '5V,5V,GND,GPIO14 (TXD),GPIO15 (RXD),GPIO18,GND,GPIO23,GPIO24,GND,GPIO25,GPIO8 (CE0),GPIO7 (CE1),ID_SC,GND,GPIO12,GND,GPIO16,GPIO20,GPIO21' } },
  { name: 'STM32 Blue Pill', width: 170, pins: {
    left: 'PB12,PB13,PB14,PB15,PA8,PA9,PA10,PA11,PA12,PA15,PB3,PB4,PB5,PB6,PB7,PB8,PB9,5V,GND,3V3',
    right: 'GND,GND,3V3,NRST,PB11,PB10,PB1,PB0,PA7,PA6,PA5,PA4,PA3,PA2,PA1,PA0,PC15,PC14,PC13,VBAT' } },
  { name: 'HC-SR04 ultrasonic', width: 150, pins: { left: 'VCC,Trig,Echo,GND' } },
  { name: 'DHT11 / DHT22 module (3-pin)', width: 150, pins: { left: 'VCC,DATA,GND' } },
  { name: 'SSD1306 I2C OLED', width: 150, i2cAddress: '0x3C (some modules: 0x3D)', pins: { left: 'GND,VCC,SCL,SDA' } },
  { name: 'MPU6050 (GY-521)', width: 150, i2cAddress: '0x68 (0x69 if AD0 is high)', pins: { left: 'VCC,GND,SCL,SDA,XDA,XCL,AD0,INT' } },
];

function pinMetadata(name: string): Pick<Board['pins'][number], 'voltage' | 'functions' | 'direction'> {
  const n = name.toUpperCase();
  const voltage = /^(3V3|3\.3V|ADC_VREF)/.test(n) ? 3.3 : /^(5V|VBUS|VUSB)/.test(n) ? 5 : undefined;
  const functions = [
    ...(n.includes('SDA') ? ['I2C-SDA'] : []), ...(n.includes('SCL') ? ['I2C-SCL'] : []),
    ...(n.includes('MOSI') ? ['SPI-MOSI'] : []), ...(n.includes('MISO') ? ['SPI-MISO'] : []), ...(n.includes('SCLK') ? ['SPI-SCLK'] : []),
    ...(/(^|\()TX\d*\)?$/.test(n) || n.includes('TXD') ? ['UART-TX'] : []), ...(/(^|\()RX\d*\)?$/.test(n) || n.includes('RXD') ? ['UART-RX'] : []),
    ...(/^(A\d+|ADC)/.test(n) ? ['ADC'] : []), ...(/^(D\d+|GPIO\d+|GP\d+)/.test(n) ? ['GPIO'] : []),
    ...(/^(D\d+|GPIO\d+|GP\d+)/.test(n) ? ['PWM'] : []),
  ];
  const direction = functions.includes('UART-TX') ? 'output' : functions.includes('UART-RX') ? 'input' : functions.some(f => f.startsWith('I2C-')) ? 'bidirectional' : undefined;
  return { ...(voltage ? { voltage } : {}), ...(functions.length ? { functions } : {}), ...(direction ? { direction } : {}) };
}

export function presetBoard(p: Preset): Board {
  const pins = (Object.entries(p.pins) as [Side, string][]).flatMap(([side, names]) =>
    names.split(',').map((name, i) => ({ id: `${side}-${i}`, name: name.trim(), side, ...pinMetadata(name.trim()) })));
  return { id: p.name, name: p.name, x: 0, y: 0, width: p.width, height: 100, pins, ...(p.notes ? { notes: p.notes } : {}), ...(p.color ? { color: p.color } : {}), ...(p.i2cAddress ? { i2cAddress: p.i2cAddress } : {}) };
}
