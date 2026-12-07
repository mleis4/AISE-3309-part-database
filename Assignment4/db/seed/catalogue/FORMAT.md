# Catalogue source files (input to scripts/build-catalogue.js)

## Part object (curated/*.json -> {"parts":[...]}, projects/*.json -> {"projects":[...],"parts":[...]})
{
  "manufacturer": "Texas Instruments",      // canonical names: Texas Instruments, STMicroelectronics, Microchip, Analog Devices,
                                             // NXP, Infineon, onsemi, Nexperia, Diodes Inc, Vishay, Rohm, Toshiba, Renesas,
                                             // Espressif, Nordic Semiconductor, Raspberry Pi, Bosch, TDK, Sensirion, Murata,
                                             // Samsung, Yageo, Panasonic, KEMET, Wurth Elektronik, Bourns, Littelfuse, Molex,
                                             // JST, TE Connectivity, Amphenol, Hirose, GCT, Lite-On, Kingbright, Abracon, ECS,
                                             // Epson, Omron, C&K, E-Switch, Winbond, Macronix, ISSI, Maxim Integrated->Analog Devices
  "mpn": "TPS62133RGTR",                     // REAL orderable part number, max 60 chars
  "name": "TPS62133 17 V 3 A step-down converter, VQFN-16",   // max 100 chars, same style as below
  "category": "Voltage Regulators",          // one of the CATEGORIES list
  "description": "One or two factual sentences: key specs, package, typical use.",  // max 400 chars
  "datasheetUrl": "https://www.ti.com/lit/gpn/tps62133",     // manufacturer URL (product page or datasheet); null if unsure
  "package": "VQFN-16",
  "price": 2.85,                             // approx CAD unit price at qty 1 at DigiKey/Mouser
  "kind": "ic"                               // ic | discrete | passive | connector | electromech | module
}

## CATEGORIES (use exactly these strings)
Resistors, Capacitors, Inductors, Crystals, Diodes, Transistors, LEDs, Circuit Protection, Connectors, Switches,
Relays, Optoelectronics, Voltage Regulators, Power Management, Microcontrollers, Wireless Modules, Sensors,
Interface ICs, Amplifiers, Data Converters, Logic ICs, Memory, Motor Drivers, Displays, Audio ICs, Timing ICs

## Parametric passives that the build script ALWAYS generates (reference these freely in BOMs)
- Yageo resistors: RC{0402|0603|0805|1206}FR-07{VALUE}L, 1%, E96 + E24 values 10R..1M.
  VALUE uses RKM: 10R, 22R, 33R, 47R, 100R, 220R, 330R, 470R, 1K, 1K5, 2K2, 4K7, 5K1, 10K, 22K, 47K, 49K9, 100K, 1M ...
  e.g. RC0603FR-0710KL, RC0603FR-074K7L, RC0402FR-075K1L, RC0805FR-07100RL, RC1206FR-0710RL. Manufacturer "Yageo".
- Samsung MLCCs (manufacturer "Samsung"), guaranteed:
  CL05B104KO5NNNC 100nF 16V X7R 0402 | CL10B104KB8NNNC 100nF 50V X7R 0603 | CL10B103KB8NNNC 10nF 50V X7R 0603
  CL10B102KB8NNNC 1nF 50V X7R 0603 | CL10A105KB8NNNC 1uF 50V X5R 0603 | CL10A475KO8NNNC 4.7uF 16V X5R 0603
  CL10A106KP8NNNC 10uF 10V X5R 0603 | CL21A106KAYNNNE 10uF 25V X5R 0805 | CL21A226MQQNNNE 22uF 6.3V X5R 0805
  CL31A476MQHNNNE 47uF 6.3V X5R 1206 | CL10C220JB8NNNC 22pF 50V C0G 0603 | CL10C100JB8NNNC 10pF 50V C0G 0603
  CL10C101JB8NNNC 100pF 50V C0G 0603 | CL21B105KBFNNNE 1uF 50V X7R 0805 | CL10B224KO8NNNC 220nF 16V X7R 0603
- Panasonic electrolytics (manufacturer "Panasonic"): EEE-FK1C101P (100uF 16V), EEE-FK1E470P (47uF 25V),
  EEE-FK1V100R (10uF 35V), EEE-FK1H221P (220uF 50V), EEE-FK1A331P (330uF 10V)
- Bourns power inductors (manufacturer "Bourns"): SRN4018-1R0M, SRN4018-2R2M, SRN4018-4R7M, SRN4018-100M, SRN4018-220M,
  SRN6045TA-100M, SRN6045TA-220M, SRN6045TA-470M
- Murata ferrite beads (manufacturer "Murata"): BLM18PG221SN1D, BLM18AG601SN1D, BLM18KG121TN1D
