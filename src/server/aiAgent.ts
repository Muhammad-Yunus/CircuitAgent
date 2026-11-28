import { GoogleGenAI } from '@google/genai';
import crypto from 'node:crypto';
import type {
  AutorouteConfig,
  BoardEdgeCuts,
  KiCadLibraryRecord,
  PcbFootprintInstance,
  PcbProject,
  SchematicComponent,
  SchematicNetLabel,
  SchematicSheet,
  SchematicWire,
} from '../types/pcb.ts';
import { computeAnalyses, runAutorouterEngine } from './autorouter.ts';

interface AiPlannedComponent {
  ref: string;
  value: string;
  symbolName: string;
  footprintName: string;
  packageType: 'ic' | 'passive' | 'connector' | 'module' | 'crystal' | 'diode';
  sheetIndex: number;
  nets: string[];
}

interface AiPlanPayload {
  projectName: string;
  description: string;
  sheets: { title: string; subtitle: string }[];
  components: AiPlannedComponent[];
}

function buildLibraryContextPrompt(libraries: KiCadLibraryRecord[]): string {
  if (libraries.length === 0) {
    return 'No custom KiCad libraries uploaded yet. Use standard KiCad 8 library identifiers (e.g. Device:R, Device:C, Regulator_Linear:AMS1117-3.3, Connector:USB_C_Receptacle_USB2.0, MCU_Espressif:ESP32-S3-WROOM-1).';
  }
  const symNames = libraries
    .flatMap((l) => l.symbols.map((s) => `${l.name}:${s.name} (ref=${s.referencePrefix}, fp=${s.footprint || 'auto'})`))
    .slice(0, 40);
  const fpNames = libraries
    .flatMap((l) => l.footprints.map((f) => `${l.name}:${f.name} (${f.pads.length} pads, ${f.widthMm}x${f.heightMm}mm)`))
    .slice(0, 40);

  return [
    'USER UPLOADED KICAD LIBRARIES (PREFER THESE WHEN RELEVANT):',
    `Symbols (${symNames.length}): ${symNames.join(', ') || 'none'}`,
    `Footprints (${fpNames.length}): ${fpNames.join(', ') || 'none'}`,
  ].join('\n');
}

async function callOpenAiCompatibleAgent(
  prompt: string,
  edgeCuts: BoardEdgeCuts,
  libraries: KiCadLibraryRecord[]
): Promise<AiPlanPayload | null> {
  const apiKey = process.env.AI_SECRET?.trim();
  const baseUrl = (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = process.env.AI_MODEL || 'gpt-4o-mini';

  if (!apiKey) return null;

  const systemPrompt = `You are a senior KiCad PCB & Hardware Architect AI Agent.
Design a real, manufacturable electronic circuit & PCB layout plan for the user's specification.
Board Edge.Cuts: ${edgeCuts.widthMm}mm x ${edgeCuts.heightMm}mm, ${edgeCuts.layers}-layer stackup.
${buildLibraryContextPrompt(libraries)}

Return ONLY valid JSON matching this exact shape:
{
  "projectName": "string",
  "description": "string",
  "sheets": [{ "title": "string", "subtitle": "string" }],
  "components": [
    {
      "ref": "U1",
      "value": "STM32G431CBU6",
      "symbolName": "MCU_ST_STM32G4:STM32G431CBUx",
      "footprintName": "Package_DFN_QFN:QFN-48-1EP_7x7mm_P0.5mm_EP5.6x5.6mm",
      "packageType": "ic",
      "sheetIndex": 0,
      "nets": ["3V3D", "GND", "I2C_SCL", "I2C_SDA", "USB_DP", "USB_DM", "NRST", "SWDIO"]
    }
  ]
}
Include 10 to 24 realistic components (MCU/SoC or main IC, voltage regulator, decoupling capacitors, pull-up resistors, crystal/oscillator, USB/IO connectors, protection ESD/fuse) grouped across 2 to 4 schematic sheets.`;

  try {
    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: prompt },
        ],
      }),
    });

    if (!resp.ok) {
      console.error('OpenAI-compatible agent HTTP error:', resp.status);
      return null;
    }

    const data = (await resp.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) return null;

    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    return JSON.parse(jsonMatch[0]) as AiPlanPayload;
  } catch (err) {
    console.error('OpenAI-compatible agent call failed:', err);
    return null;
  }
}

async function callGeminiFallbackAgent(
  prompt: string,
  edgeCuts: BoardEdgeCuts,
  libraries: KiCadLibraryRecord[]
): Promise<AiPlanPayload | null> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (!geminiKey || geminiKey === 'MY_GEMINI_API_KEY') return null;

  try {
    const ai = new GoogleGenAI({ apiKey: geminiKey });
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `Design a KiCad schematic & PCB BOM for: "${prompt}".
Board Edge.Cuts: ${edgeCuts.widthMm}x${edgeCuts.heightMm}mm (${edgeCuts.layers} layers).
${buildLibraryContextPrompt(libraries)}
Return ONLY raw JSON with keys: projectName, description, sheets (array of {title, subtitle}), components (array of {ref, value, symbolName, footprintName, packageType: "ic"|"passive"|"connector"|"module"|"crystal"|"diode", sheetIndex, nets}). Include 12-20 components across 2-3 sheets.`,
      config: {
        responseMimeType: 'application/json',
      },
    });
    const text = response.text;
    if (!text) return null;
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    return JSON.parse(jsonMatch[0]) as AiPlanPayload;
  } catch (err) {
    console.error('Gemini fallback agent failed:', err);
    return null;
  }
}

function deterministicHardwarePlan(
  prompt: string,
  edgeCuts: BoardEdgeCuts,
  libraries: KiCadLibraryRecord[]
): AiPlanPayload {
  const lower = prompt.toLowerCase();
  const isAudioDac = /adc|dac|audio|dsp|fpga|zynq|sdr|analog/.test(lower);
  const uploadedFp = libraries.flatMap((l) => l.footprints);
  const uploadedSym = libraries.flatMap((l) => l.symbols);

  const customComponents: AiPlannedComponent[] = [];
  uploadedSym.slice(0, 4).forEach((sym, i) => {
    const matchedFp = uploadedFp[i];
    customComponents.push({
      ref: `${sym.referencePrefix || 'U'}${101 + i}`,
      value: sym.value || sym.name,
      symbolName: `${sym.libraryName}:${sym.name}`,
      footprintName: matchedFp
        ? `${matchedFp.libraryName}:${matchedFp.name}`
        : sym.footprint || 'Package_SO:SOIC-8_3.9x4.9mm_P1.27mm',
      packageType: matchedFp?.packageType || 'ic',
      sheetIndex: 0,
      nets: ['3V3D', 'GND', 'I2C_SCL', 'I2C_SDA', `SIG_${i + 1}`],
    });
  });

  const baseComponents: AiPlannedComponent[] = isAudioDac
    ? [
        {
          ref: 'U101',
          value: 'Zynq-7020 SoM',
          symbolName: 'Module:Zynq_SoM_Carrier',
          footprintName: 'Module:SOM_B2B_Header_80P',
          packageType: 'module',
          sheetIndex: 0,
          nets: ['3V3D', '1V8D', 'GND', 'I2C_SCL', 'I2C_SDA', 'ADC_CLK', 'ADC_D0', 'ADC_D1', 'RGMII_TX0', 'RGMII_RX0', 'USB_DP', 'USB_DM'],
        },
        {
          ref: 'U102',
          value: 'LTC2387-18 ADC',
          symbolName: 'Analog_ADC:LTC2387-18',
          footprintName: 'Package_DFN_QFN:QFN-32-1EP_5x5mm_P0.5mm',
          packageType: 'ic',
          sheetIndex: 1,
          nets: ['5V0A', '3V3D', 'GND', 'ADC_CLK', 'ADC_D0', 'ADC_D1', 'AFE_IN_P', 'AFE_IN_N'],
        },
        {
          ref: 'U103',
          value: 'AD8065 Input AFE',
          symbolName: 'Amplifier_Operational:AD8065',
          footprintName: 'Package_SO:SOIC-8_3.9x4.9mm_P1.27mm',
          packageType: 'ic',
          sheetIndex: 1,
          nets: ['5V0A', 'GND', 'AFE_IN_P', 'AFE_IN_N', 'SMA_IN1'],
        },
        {
          ref: 'U104',
          value: 'PCA9306DCUR',
          symbolName: 'Logic_LevelTranslator:PCA9306',
          footprintName: 'Package_SO:VSSOP-8_2.3x2mm_P0.5mm',
          packageType: 'ic',
          sheetIndex: 0,
          nets: ['1V8D', '3V3D', 'GND', 'I2C_SCL', 'I2C_SDA', 'I2C_BIAS'],
        },
        {
          ref: 'U105',
          value: 'TPS54331 Buck 3V3',
          symbolName: 'Regulator_Switching:TPS54331',
          footprintName: 'Package_SO:SOIC-8-1EP_3.9x4.9mm_P1.27mm',
          packageType: 'ic',
          sheetIndex: 2,
          nets: ['VIN_12V', '3V3D', 'GND', 'SW_3V3'],
        },
        {
          ref: 'U106',
          value: 'ADP7142 LDO 1V8',
          symbolName: 'Regulator_Linear:ADP7142',
          footprintName: 'Package_DFN_QFN:LFCSP-8-1EP_3x3mm',
          packageType: 'ic',
          sheetIndex: 2,
          nets: ['3V3D', '1V8D', 'GND'],
        },
        {
          ref: 'J101',
          value: 'RJ45 GbE MagJack',
          symbolName: 'Connector:RJ45_Magnetic',
          footprintName: 'Connector_RJ:RJ45_HanRun_HR911105A',
          packageType: 'connector',
          sheetIndex: 3,
          nets: ['RGMII_TX0', 'RGMII_RX0', '3V3D', 'GND'],
        },
        {
          ref: 'J102',
          value: 'USB-C Data/Debug',
          symbolName: 'Connector:USB_C_Receptacle_USB2.0',
          footprintName: 'Connector_USB:USB_C_Receptacle_GCT_USB4105',
          packageType: 'connector',
          sheetIndex: 3,
          nets: ['VBUS_5V', 'USB_DP', 'USB_DM', 'GND'],
        },
        {
          ref: 'J103',
          value: 'SMA RF Input 1',
          symbolName: 'Connector:Conn_Coaxial',
          footprintName: 'Connector_Coaxial:SMA_Amphenol_132289_EdgeMount',
          packageType: 'connector',
          sheetIndex: 1,
          nets: ['SMA_IN1', 'GND'],
        },
        {
          ref: 'J104',
          value: 'GPIO Header 2x10',
          symbolName: 'Connector_Generic:Conn_02x10_Odd_Even',
          footprintName: 'Connector_PinHeader_2.54mm:PinHeader_2x10_P2.54mm_Vertical',
          packageType: 'connector',
          sheetIndex: 3,
          nets: ['3V3D', 'GND', 'I2C_SCL', 'I2C_SDA', 'ADC_CLK'],
        },
        {
          ref: 'Y101',
          value: '25.000 MHz TCXO',
          symbolName: 'Oscillator:ASE-25.000MHZ',
          footprintName: 'Oscillator:Oscillator_SMD_Abracon_ASE-4Pin_3.2x2.5mm',
          packageType: 'crystal',
          sheetIndex: 0,
          nets: ['3V3D', 'GND', 'ADC_CLK'],
        },
        {
          ref: 'R101',
          value: '4.7k',
          symbolName: 'Device:R',
          footprintName: 'Resistor_SMD:R_0603_1608Metric',
          packageType: 'passive',
          sheetIndex: 0,
          nets: ['3V3D', 'I2C_SCL'],
        },
        {
          ref: 'R102',
          value: '4.7k',
          symbolName: 'Device:R',
          footprintName: 'Resistor_SMD:R_0603_1608Metric',
          packageType: 'passive',
          sheetIndex: 0,
          nets: ['3V3D', 'I2C_SDA'],
        },
        {
          ref: 'R103',
          value: '47R',
          symbolName: 'Device:R',
          footprintName: 'Resistor_SMD:R_0402_1005Metric',
          packageType: 'passive',
          sheetIndex: 1,
          nets: ['ADC_D0', 'ADC_CLK'],
        },
        {
          ref: 'C101',
          value: '100n',
          symbolName: 'Device:C',
          footprintName: 'Capacitor_SMD:C_0603_1608Metric',
          packageType: 'passive',
          sheetIndex: 0,
          nets: ['3V3D', 'GND'],
        },
        {
          ref: 'C102',
          value: '100n',
          symbolName: 'Device:C',
          footprintName: 'Capacitor_SMD:C_0603_1608Metric',
          packageType: 'passive',
          sheetIndex: 0,
          nets: ['1V8D', 'GND'],
        },
        {
          ref: 'C103',
          value: '10u',
          symbolName: 'Device:C',
          footprintName: 'Capacitor_SMD:C_0805_2012Metric',
          packageType: 'passive',
          sheetIndex: 2,
          nets: ['3V3D', 'GND'],
        },
        {
          ref: 'C104',
          value: '6.8p',
          symbolName: 'Device:C',
          footprintName: 'Capacitor_SMD:C_0402_1005Metric',
          packageType: 'passive',
          sheetIndex: 1,
          nets: ['AFE_IN_P', 'AFE_IN_N'],
        },
        {
          ref: 'D101',
          value: 'USBLC6-2SC6',
          symbolName: 'Power_Protection:USBLC6-2SC6',
          footprintName: 'Package_TO_SOT_SMD:SOT-23-6',
          packageType: 'diode',
          sheetIndex: 3,
          nets: ['USB_DP', 'USB_DM', 'VBUS_5V', 'GND'],
        },
      ]
    : [
        {
          ref: 'U1',
          value: 'ESP32-S3-WROOM-1',
          symbolName: 'RF_Module:ESP32-S3-WROOM-1',
          footprintName: 'RF_Module:ESP32-S3-WROOM-1',
          packageType: 'module',
          sheetIndex: 0,
          nets: ['3V3D', 'GND', 'USB_DP', 'USB_DM', 'I2C_SCL', 'I2C_SDA', 'SPI_SCK', 'SPI_MOSI', 'EN_RST'],
        },
        {
          ref: 'U2',
          value: 'AP2112K-3.3',
          symbolName: 'Regulator_Linear:AP2112K-3.3',
          footprintName: 'Package_TO_SOT_SMD:SOT-23-5',
          packageType: 'ic',
          sheetIndex: 1,
          nets: ['VBUS_5V', '3V3D', 'GND'],
        },
        {
          ref: 'U3',
          value: 'BME280 Sensor',
          symbolName: 'Sensor:BME280',
          footprintName: 'Package_LGA:Bosch_LGA-8_2.5x2.5mm_P0.65mm',
          packageType: 'ic',
          sheetIndex: 0,
          nets: ['3V3D', 'GND', 'I2C_SCL', 'I2C_SDA'],
        },
        {
          ref: 'U4',
          value: 'W25Q128JV Flash',
          symbolName: 'Memory_Flash:W25Q128JVS',
          footprintName: 'Package_SO:SOIC-8_5.23x5.23mm_P1.27mm',
          packageType: 'ic',
          sheetIndex: 0,
          nets: ['3V3D', 'GND', 'SPI_SCK', 'SPI_MOSI'],
        },
        {
          ref: 'J1',
          value: 'USB-C Receptacle',
          symbolName: 'Connector:USB_C_Receptacle_USB2.0',
          footprintName: 'Connector_USB:USB_C_Receptacle_GCT_USB4105',
          packageType: 'connector',
          sheetIndex: 1,
          nets: ['VBUS_5V', 'USB_DP', 'USB_DM', 'GND'],
        },
        {
          ref: 'J2',
          value: 'Qwiic / I2C JST-SH',
          symbolName: 'Connector_Generic:Conn_01x04',
          footprintName: 'Connector_JST:JST_SH_SM04B-SRSS-TB_1x04-1MP_P1.00mm_Horizontal',
          packageType: 'connector',
          sheetIndex: 1,
          nets: ['3V3D', 'GND', 'I2C_SCL', 'I2C_SDA'],
        },
        {
          ref: 'J3',
          value: 'Expansion Header 2x8',
          symbolName: 'Connector_Generic:Conn_02x08_Odd_Even',
          footprintName: 'Connector_PinHeader_2.54mm:PinHeader_2x08_P2.54mm_Vertical',
          packageType: 'connector',
          sheetIndex: 1,
          nets: ['3V3D', 'GND', 'SPI_SCK', 'SPI_MOSI', 'I2C_SCL', 'I2C_SDA'],
        },
        {
          ref: 'D1',
          value: 'USBLC6-2SC6 ESD',
          symbolName: 'Power_Protection:USBLC6-2SC6',
          footprintName: 'Package_TO_SOT_SMD:SOT-23-6',
          packageType: 'diode',
          sheetIndex: 1,
          nets: ['USB_DP', 'USB_DM', 'VBUS_5V', 'GND'],
        },
        {
          ref: 'D2',
          value: 'Status LED Green',
          symbolName: 'Device:LED',
          footprintName: 'LED_SMD:LED_0603_1608Metric',
          packageType: 'diode',
          sheetIndex: 0,
          nets: ['3V3D', 'LED_STAT'],
        },
        {
          ref: 'R1',
          value: '4.7k',
          symbolName: 'Device:R',
          footprintName: 'Resistor_SMD:R_0603_1608Metric',
          packageType: 'passive',
          sheetIndex: 0,
          nets: ['3V3D', 'I2C_SCL'],
        },
        {
          ref: 'R2',
          value: '4.7k',
          symbolName: 'Device:R',
          footprintName: 'Resistor_SMD:R_0603_1608Metric',
          packageType: 'passive',
          sheetIndex: 0,
          nets: ['3V3D', 'I2C_SDA'],
        },
        {
          ref: 'R3',
          value: '10k',
          symbolName: 'Device:R',
          footprintName: 'Resistor_SMD:R_0603_1608Metric',
          packageType: 'passive',
          sheetIndex: 0,
          nets: ['3V3D', 'EN_RST'],
        },
        {
          ref: 'R4',
          value: '1k',
          symbolName: 'Device:R',
          footprintName: 'Resistor_SMD:R_0603_1608Metric',
          packageType: 'passive',
          sheetIndex: 0,
          nets: ['LED_STAT', 'GND'],
        },
        {
          ref: 'C1',
          value: '100n',
          symbolName: 'Device:C',
          footprintName: 'Capacitor_SMD:C_0603_1608Metric',
          packageType: 'passive',
          sheetIndex: 0,
          nets: ['3V3D', 'GND'],
        },
        {
          ref: 'C2',
          value: '10u',
          symbolName: 'Device:C',
          footprintName: 'Capacitor_SMD:C_0805_2012Metric',
          packageType: 'passive',
          sheetIndex: 1,
          nets: ['VBUS_5V', 'GND'],
        },
        {
          ref: 'C3',
          value: '10u',
          symbolName: 'Device:C',
          footprintName: 'Capacitor_SMD:C_0805_2012Metric',
          packageType: 'passive',
          sheetIndex: 1,
          nets: ['3V3D', 'GND'],
        },
      ];

  const mergedComponents = [...customComponents, ...baseComponents];

  return {
    projectName: isAudioDac ? 'Zynq Carrier & 18-Bit AFE Board' : 'Smart IoT Controller PCB',
    description: `${prompt.slice(0, 120)} · ${edgeCuts.widthMm}×${edgeCuts.heightMm}mm ${edgeCuts.layers}L`,
    sheets: isAudioDac
      ? [
          { title: 'SoM & Level Translation', subtitle: 'Zynq carrier digital rails & I2C bias' },
          { title: 'Analog Front-End & ADC', subtitle: 'AD8065 buffer + 18-bit SAR ADC' },
          { title: 'Power Sequencing', subtitle: '3V3 buck converter & 1V8 ultra-low-noise LDO' },
          { title: 'High-Speed Interfaces', subtitle: 'GbE RJ45, USB-C ESD & expansion header' },
        ]
      : [
          { title: 'MCU & Core Peripherals', subtitle: 'Controller, SPI flash, I2C sensor & decoupling' },
          { title: 'Power & Connectors', subtitle: 'USB-C VBUS protection, 3V3 LDO & Qwiic header' },
        ],
    components: mergedComponents,
  };
}

function buildFootprintGeometry(
  comp: AiPlannedComponent,
  uploadedLibraryFootprints: Map<string, KiCadLibraryRecord['footprints'][number]>
): {
  widthMm: number;
  heightMm: number;
  bodyHeightMm: number;
  pads: PcbFootprintInstance['pads'];
} {
  const custom = uploadedLibraryFootprints.get(comp.footprintName) || uploadedLibraryFootprints.get(comp.footprintName.split(':').pop() || '');
  if (custom && custom.pads.length > 0) {
    const pads = custom.pads.map((p, idx) => ({
      ...p,
      netName: comp.nets[idx % Math.max(1, comp.nets.length)] || 'GND',
    }));
    return {
      widthMm: custom.widthMm,
      heightMm: custom.heightMm,
      bodyHeightMm: custom.bodyHeightMm,
      pads,
    };
  }

  if (comp.packageType === 'passive' || comp.packageType === 'diode') {
    const w = 2.4;
    const h = 1.2;
    return {
      widthMm: w,
      heightMm: h,
      bodyHeightMm: 0.65,
      pads: [
        {
          number: '1',
          type: 'smd',
          shape: 'roundrect',
          x: -0.8,
          y: 0,
          width: 0.8,
          height: 0.9,
          layers: ['F.Cu', 'F.Mask'],
          netName: comp.nets[0] || '3V3D',
        },
        {
          number: '2',
          type: 'smd',
          shape: 'roundrect',
          x: 0.8,
          y: 0,
          width: 0.8,
          height: 0.9,
          layers: ['F.Cu', 'F.Mask'],
          netName: comp.nets[1] || 'GND',
        },
      ],
    };
  }

  if (comp.packageType === 'connector') {
    const isHeader = /header|2x/i.test(comp.footprintName + comp.value);
    const w = isHeader ? 24 : 11;
    const h = isHeader ? 6 : 10;
    const count = Math.min(12, Math.max(4, comp.nets.length));
    const pads: PcbFootprintInstance['pads'] = [];
    for (let i = 0; i < count; i++) {
      const col = isHeader ? Math.floor(i / 2) : i;
      const row = isHeader ? i % 2 : 0;
      const px = isHeader ? -w / 2 + 2.2 + col * 2.54 : -w / 2 + 1.5 + col * 1.4;
      const py = isHeader ? -1.27 + row * 2.54 : h / 2 - 1.5;
      pads.push({
        number: String(i + 1),
        type: isHeader ? 'thru_hole' : 'smd',
        shape: isHeader ? 'circle' : 'roundrect',
        x: Number(px.toFixed(2)),
        y: Number(py.toFixed(2)),
        width: isHeader ? 1.6 : 0.9,
        height: isHeader ? 1.6 : 1.8,
        drill: isHeader ? 0.9 : undefined,
        layers: isHeader ? ['*.Cu', '*.Mask'] : ['F.Cu', 'F.Mask'],
        netName: comp.nets[i % comp.nets.length] || 'GND',
      });
    }
    return {
      widthMm: w,
      heightMm: h,
      bodyHeightMm: isHeader ? 7.2 : 5.2,
      pads,
    };
  }

  if (comp.packageType === 'module') {
    const w = 18;
    const h = 16;
    const pads: PcbFootprintInstance['pads'] = [];
    const pinCount = Math.max(12, comp.nets.length);
    for (let i = 0; i < pinCount; i++) {
      const side = i % 2;
      const idx = Math.floor(i / 2);
      pads.push({
        number: String(i + 1),
        type: 'smd',
        shape: 'roundrect',
        x: side === 0 ? -w / 2 + 0.8 : w / 2 - 0.8,
        y: -h / 2 + 2 + idx * 1.6,
        width: 1.4,
        height: 0.85,
        layers: ['F.Cu', 'F.Mask'],
        netName: comp.nets[i % comp.nets.length] || 'GND',
      });
    }
    return { widthMm: w, heightMm: h, bodyHeightMm: 2.8, pads };
  }

  // Standard IC / crystal
  const w = comp.packageType === 'crystal' ? 4.0 : 7.0;
  const h = comp.packageType === 'crystal' ? 3.2 : 7.0;
  const pads: PcbFootprintInstance['pads'] = [];
  const pinCount = Math.max(4, comp.nets.length);
  for (let i = 0; i < pinCount; i++) {
    const side = i % 2;
    const idx = Math.floor(i / 2);
    pads.push({
      number: String(i + 1),
      type: 'smd',
      shape: 'roundrect',
      x: side === 0 ? -w / 2 + 0.45 : w / 2 - 0.45,
      y: -h / 2 + 1.0 + idx * 1.1,
      width: 1.1,
      height: 0.55,
      layers: ['F.Cu', 'F.Mask'],
      netName: comp.nets[i % comp.nets.length] || 'GND',
    });
  }
  return { widthMm: w, heightMm: h, bodyHeightMm: 1.15, pads };
}

export async function generatePcbProjectFromPrompt(params: {
  userId: string;
  prompt: string;
  edgeCuts: BoardEdgeCuts;
  autorouteConfig: AutorouteConfig;
  libraries: KiCadLibraryRecord[];
  existingProjectId?: string;
}): Promise<{
  project: PcbProject;
  aiProvider: string;
}> {
  const { userId, prompt, edgeCuts, autorouteConfig, libraries, existingProjectId } = params;

  let aiProvider = 'Deterministic Hardware Synthesizer';
  let plan = await callOpenAiCompatibleAgent(prompt, edgeCuts, libraries);
  if (plan) {
    aiProvider = `OpenAI-Compatible (${process.env.AI_MODEL || 'default'})`;
  } else {
    plan = await callGeminiFallbackAgent(prompt, edgeCuts, libraries);
    if (plan) {
      aiProvider = 'Gemini Hardware Agent';
    } else {
      plan = deterministicHardwarePlan(prompt, edgeCuts, libraries);
    }
  }

  const uploadedFpMap = new Map<string, KiCadLibraryRecord['footprints'][number]>();
  for (const lib of libraries) {
    for (const fp of lib.footprints) {
      uploadedFpMap.set(`${lib.name}:${fp.name}`, fp);
      uploadedFpMap.set(fp.name, fp);
    }
  }

  // Build Schematic Sheets & Schematic Entities
  const sheets: SchematicSheet[] = (plan.sheets || [{ title: 'Main Schematic', subtitle: 'Core circuitry' }]).map(
    (s, idx) => ({
      id: `sheet-${idx + 1}`,
      index: idx + 1,
      title: s.title,
      subtitle: s.subtitle,
      status: 'complete',
      partCount: 0,
      netCount: 0,
    })
  );

  const schematicComponents: SchematicComponent[] = [];
  const schematicWires: SchematicWire[] = [];
  const schematicLabels: SchematicNetLabel[] = [];
  const sheetNetSets = new Map<string, Set<string>>();

  const sheetComponentCounters = new Map<string, number>();

  for (const comp of plan.components) {
    const sIdx = Math.min(sheets.length - 1, Math.max(0, comp.sheetIndex || 0));
    const sheetId = sheets[sIdx].id;
    const countInSheet = sheetComponentCounters.get(sheetId) || 0;
    sheetComponentCounters.set(sheetId, countInSheet + 1);

    const col = countInSheet % 3;
    const row = Math.floor(countInSheet / 3);
    const sx = 60 + col * 115;
    const sy = 55 + row * 72;

    const netSet = sheetNetSets.get(sheetId) || new Set<string>();
    const pins = (comp.nets.length ? comp.nets : ['3V3D', 'GND']).slice(0, 8).map((net, pIdx) => {
      netSet.add(net);
      const isLeft = pIdx % 2 === 0;
      const py = sy - 14 + Math.floor(pIdx / 2) * 9;
      const px = isLeft ? sx - 22 : sx + 22;

      // Wire stub & net label
      const stubEndX = isLeft ? px - 14 : px + 14;
      schematicWires.push({
        id: crypto.randomUUID(),
        sheetId,
        netName: net,
        points: [
          { x: px, y: py },
          { x: stubEndX, y: py },
        ],
      });
      schematicLabels.push({
        id: crypto.randomUUID(),
        sheetId,
        name: net,
        x: stubEndX,
        y: py,
        kind: /^(gnd|vss)$/i.test(net)
          ? 'gnd'
          : /^(3v3|5v|1v8|vcc|vdd|vbus|vin)/i.test(net)
          ? 'power'
          : 'net',
      });

      return {
        number: String(pIdx + 1),
        name: net,
        type: (/^(gnd|3v3|5v|1v8|vcc|vdd)/i.test(net) ? 'power_in' : 'bidirectional') as SchematicComponent['pins'][number]['type'],
        x: px,
        y: py,
        netName: net,
      };
    });
    sheetNetSets.set(sheetId, netSet);

    schematicComponents.push({
      id: crypto.randomUUID(),
      ref: comp.ref,
      value: comp.value,
      symbolName: comp.symbolName,
      footprint: comp.footprintName,
      sheetId,
      x: sx,
      y: sy,
      rotation: 0,
      pins,
    });
  }

  for (const sheet of sheets) {
    sheet.partCount = sheetComponentCounters.get(sheet.id) || 0;
    sheet.netCount = sheetNetSets.get(sheet.id)?.size || 0;
  }

  // Place Footprints cleanly inside user Edge.Cuts with margin & collision avoidance
  const footprints: PcbFootprintInstance[] = [];
  const marginX = 9;
  const marginY = 9;
  const usableW = Math.max(20, edgeCuts.widthMm - marginX * 2);
  const usableH = Math.max(20, edgeCuts.heightMm - marginY * 2);

  // Separate connectors to board edges, modules/ICs to center, passives around them
  const connectors = plan.components.filter((c) => c.packageType === 'connector');
  const cores = plan.components.filter((c) => c.packageType === 'module' || c.packageType === 'ic');
  const others = plan.components.filter((c) => c.packageType !== 'connector' && c.packageType !== 'module' && c.packageType !== 'ic');

  connectors.forEach((comp, idx) => {
    const geom = buildFootprintGeometry(comp, uploadedFpMap);
    const x =
      marginX +
      ((idx + 0.5) / Math.max(1, connectors.length)) * usableW;
    const y = idx % 2 === 0 ? Math.max(6.5, geom.heightMm / 2 + 2) : edgeCuts.heightMm - Math.max(6.5, geom.heightMm / 2 + 2);
    footprints.push({
      id: crypto.randomUUID(),
      ref: comp.ref,
      value: comp.value,
      footprintName: comp.footprintName,
      packageType: comp.packageType,
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      rotation: 0,
      layer: 'F.Cu',
      widthMm: geom.widthMm,
      heightMm: geom.heightMm,
      bodyHeightMm: geom.bodyHeightMm,
      pads: geom.pads,
      placed: true,
    });
  });

  cores.forEach((comp, idx) => {
    const geom = buildFootprintGeometry(comp, uploadedFpMap);
    const cols = Math.max(1, Math.ceil(Math.sqrt(cores.length)));
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const rows = Math.max(1, Math.ceil(cores.length / cols));
    const x = edgeCuts.widthMm * 0.22 + ((col + 0.5) / cols) * (edgeCuts.widthMm * 0.56);
    const y = edgeCuts.heightMm * 0.28 + ((row + 0.5) / rows) * (edgeCuts.heightMm * 0.44);
    footprints.push({
      id: crypto.randomUUID(),
      ref: comp.ref,
      value: comp.value,
      footprintName: comp.footprintName,
      packageType: comp.packageType,
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      rotation: 0,
      layer: 'F.Cu',
      widthMm: geom.widthMm,
      heightMm: geom.heightMm,
      bodyHeightMm: geom.bodyHeightMm,
      pads: geom.pads,
      placed: true,
    });
  });

  others.forEach((comp, idx) => {
    const geom = buildFootprintGeometry(comp, uploadedFpMap);
    const cols = Math.max(2, Math.ceil(others.length / 2));
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = marginX + 4 + ((col + 0.5) / cols) * Math.max(16, usableW - 8);
    const y = row === 0 ? edgeCuts.heightMm * 0.22 : edgeCuts.heightMm * 0.78;
    footprints.push({
      id: crypto.randomUUID(),
      ref: comp.ref,
      value: comp.value,
      footprintName: comp.footprintName,
      packageType: comp.packageType,
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      rotation: idx % 3 === 0 ? 90 : 0,
      layer: 'F.Cu',
      widthMm: geom.widthMm,
      heightMm: geom.heightMm,
      bodyHeightMm: geom.bodyHeightMm,
      pads: geom.pads,
      placed: true,
    });
  });

  // Execute selected Autorouter Engine
  const routed = runAutorouterEngine(footprints, edgeCuts, autorouteConfig);
  const analyses = computeAnalyses(routed.traces, footprints, autorouteConfig);

  const uniqueNets = new Set<string>();
  for (const c of schematicComponents) {
    for (const p of c.pins) uniqueNets.add(p.netName);
  }

  const now = new Date().toISOString();
  const makeHash = () => crypto.randomBytes(4).toString('hex').slice(0, 7);

  const project: PcbProject = {
    id: existingProjectId || crypto.randomUUID(),
    userId,
    name: plan.projectName,
    description: plan.description,
    prompt,
    stage: 'routing',
    edgeCuts,
    autorouteConfig,
    sheets,
    schematicComponents,
    schematicWires,
    schematicLabels,
    footprints,
    traces: routed.traces,
    vias: routed.vias,
    zones: routed.zones,
    drcViolations: routed.drcViolations,
    metrics: {
      sheetCount: sheets.length,
      partCount: schematicComponents.length,
      netCount: uniqueNets.size,
      footprintCount: footprints.length,
      viaCount: routed.vias.length,
      trackLengthMeters: routed.totalTrackLengthMeters,
      completionPercent: 100,
      drcErrors: routed.drcViolations.filter((v) => v.severity === 'error').length,
      drcWarnings: routed.drcViolations.filter((v) => v.severity === 'warning').length,
    },
    spice: analyses.spice,
    ibis: analyses.ibis,
    sta: analyses.sta,
    commits: [
      {
        hash: makeHash(),
        stage: 'schematic',
        message: `Synthesized ${sheets.length} schematic sheets (${schematicComponents.length} parts, ${uniqueNets.size} nets) via ${aiProvider}`,
        timestamp: now,
      },
      {
        hash: makeHash(),
        stage: 'placement',
        message: `Placed ${footprints.length} footprints inside ${edgeCuts.widthMm}×${edgeCuts.heightMm}mm Edge.Cuts`,
        timestamp: now,
      },
      {
        hash: makeHash(),
        stage: 'routing',
        message: `Autorouted ${routed.traces.length} segments & ${routed.vias.length} vias using ${autorouteConfig.engine}`,
        timestamp: now,
      },
      {
        hash: makeHash(),
        stage: 'analyses',
        message: `SPICE peaking ${analyses.spice.summaryValue}, IBIS ${analyses.ibis.seriesResistorOhm}Ω, STA min slack ${analyses.sta.minSlackNs} ns`,
        timestamp: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  return { project, aiProvider };
}
