# Seed catalogue provenance (WP6)

File: [`catalogue.json`](catalogue.json). Checked on **2026-12-07**. Currency: **CAD**.

## What is verified and what is an estimate

**Prices, stock, minimum order, order multiple and shipping days in this seed are prepared CAD planning estimates, not live quotes.** They were chosen to be roughly realistic and to make the demo deterministic. Every listing carries `"sourceType": "planning_estimate"` and `"checkedAt": "2026-12-07"`. Where we read a live price or stock figure during checking, it only served as a sanity check. Several real listings showed 0 stock on the check date, but the seed assigns them positive planning stock on purpose. Before buying, confirm price and availability on the distributor page.

The following were checked against real sources: manufacturer, manufacturer part number (MPN), distributor part number (SKU), product URL and datasheet URL. No SKU was invented. Any listing we could not verify was left out (see "Omitted listings").

## How the checks were done

- The agent sandbox cannot open distributor sites directly with `curl` (the egress proxy returns 403). Pages were read through the WebFetch tool, which sometimes served a cached copy dated September–December 2026, and found through WebSearch.
- **DigiKey (`verified: "page"`)**: we found each product page by web search, then read it with WebFetch. The page's packaging table shows the DigiKey part numbers for Tape & Reel, Cut Tape and Digi-Reel, and the seed uses the **Cut Tape** SKU (`…-1-ND` / `…CT-ND`). The one exception is the Sullins header, which is Bulk only. DigiKey product IDs (the number at the end of the URL) are the same on all of its regional sites. For some parts the page we read was a regional mirror of the same product ID: CL10A106KP8NNNC and RC0603FR-0710KL on digikey.co.uk, CL10B104KB8NNNC on digikey.cn, LTST-C191KGKT and USBLC6-2SC6 on digikey.com, PRPC040SAAN-RC on digikey.com.mx. The seed stores the equivalent `digikey.ca` URL. The STM32G431CBT6 page did not show its packaging in the part we could read; DigiKey sells this LQFP part in trays, so `Tray` is an assumption.
- **Mouser (`verified: "page"`)**: we ran a mouser.ca keyword search (`https://www.mouser.ca/c/?q=<MPN>`) through WebFetch. For each part it returned the exact-match Mouser part number, the manufacturer and the canonical `mouser.ca/en/ProductDetail/...?qs=...` URL, which the seed stores. USB4105-GF-A was read from its product page `https://www.mouser.ca/ProductDetail/640-USB4105-GF-A`. The STM32G431CBT6 product page in the architecture document was read directly.
- **LCSC (`verified: "search"`)**: the LCSC product codes and URLs (C19702, C98220, C125098) come from web search result listings for the MPN. The LCSC pages themselves were not opened, so these three listings are search-verified only.
- **Datasheet URLs** were copied from the DigiKey product pages.

## Manufacturer naming

Manufacturer names follow the spelling already used in the A3 dump, so seed parts group with existing data: `Samsung` (Samsung Electro-Mechanics), `Diodes Inc` (Diodes Incorporated), `Lite-On`, `Infineon`, `onsemi`, `Abracon`, `Yageo`, `Bosch` (Bosch Sensortec), `TDK` (TDK InvenSense), `Texas Instruments`, `STMicroelectronics`. New manufacturers are `GCT`, `Sullins Connector Solutions` and `JLCPCB`. The A3 dump already contains the part key `('Bosch','BME280')`, with no listings. The seed uses the same key, so the importer should upsert that part rather than insert it again.

## Parts and listings

| # | Manufacturer | MPN | DigiKey SKU | Mouser SKU | Other |
|---|---|---|---|---|---|
| 1 | STMicroelectronics | STM32G431CBT6 | 497-19473-ND | 511-STM32G431CBT6 | |
| 2 | Diodes Inc | AP2112K-3.3TRG1 | AP2112K-3.3TRG1DICT-ND | 621-AP2112K-3.3TRG1 | |
| 3 | Texas Instruments | TPS563200DDCR | 296-43663-1-ND | 595-TPS563200DDCR | |
| 4 | GCT | USB4105-GF-A | 2073-USB4105-GF-ACT-ND | 640-USB4105-GF-A | |
| 5 | Samsung | CL10A106KP8NNNC | 1276-1192-1-ND | 187-CL10A106KP8NNNC | LCSC C19702 (search) |
| 6 | Samsung | CL10B104KB8NNNC | 1276-1000-1-ND | 187-CL10B104KB8NNNC | |
| 7 | Yageo | RC0603FR-0710KL | 311-10.0KHRCT-ND | 603-RC0603FR-0710KL | LCSC C98220 (search) |
| 8 | STMicroelectronics | USBLC6-2SC6 | 497-5235-1-ND | 511-USBLC6-2SC6 | |
| 9 | Lite-On | LTST-C191KGKT | 160-1446-1-ND | 859-LTST-C191KGKT | LCSC C125098 (search) |
| 10 | Infineon | IRLML6344TRPBF | IRLML6344TRPBFCT-ND | 942-IRLML6344TRPBF | |
| 11 | onsemi | MBR0520LT1G | MBR0520LT1GOSCT-ND | 863-MBR0520LT1G | |
| 12 | Texas Instruments | SN65HVD230DR | 296-11654-1-ND | 595-SN65HVD230DR | |
| 13 | Bosch | BME280 | 828-1063-1-ND | 262-BME280 | |
| 14 | TDK | ICM-42688-P | 1428-ICM-42688-PCT-ND | 410-ICM-42688-P | |
| 15 | Texas Instruments | DRV8833PWPR | 296-29434-1-ND | 595-DRV8833PWPR | |
| 16 | Abracon | ABMM-8.000MHZ-B2-T | 535-9164-1-ND | 815-ABMM-8-B2-T | |
| 17 | Sullins Connector Solutions | PRPC040SAAN-RC | S1011EC-40-ND (Bulk) | — not carried | |
| 18 | JLCPCB | RMC-PCB-REVB | — | — | no offers (demo case d) |

In total: 18 parts, 36 listings (17 DigiKey, 16 Mouser, 3 LCSC) and 5 projects.

### Omitted listings

- **PRPC040SAAN-RC at Mouser**: a mouser.ca search for the MPN returned "No results", so the seed has no Mouser listing for it.
- **RMC-PCB-REVB**: a team-designed bare PCB ordered from the fabricator with the team's Gerbers. No distributor stocks it, so it deliberately has no listings.
- We did not add other distributors (Adafruit, SparkFun, Newark, Arrow) because we did not open and verify a matching listing at them.

## Demo cases

Shipping fees are the `distributor` table values in the A3 dump: DigiKey 8.99, Mouser 7.99, LCSC 4.50. Order quantity is the required quantity raised to the minimum order and then rounded up to the order multiple. A listing is eligible only when its stock is at least the order quantity. A single-offer estimate is ordered quantity × unit price + that distributor's shipping fee. The principal project is **Rover Motor Controller** (`rover-motor-controller`, 11 lines, five-board build). It contains demo cases a, b, c and d.

### a) Shortage: IRLML6344TRPBF (Infineon), required 40

| Listing | Stock | Order qty | Eligible |
|---|---|---|---|
| DigiKey IRLML6344TRPBFCT-ND @ 0.92 | 25 | 40 | no |
| Mouser 942-IRLML6344TRPBF @ 0.97 | 18 | 40 | no |

The best single listing has 25 units, so the line is **15 short**. Neither listing can supply the line by itself. If stock were ignored, the totals would be 45.79 (DigiKey) and 46.79 (Mouser).

### b) Packaging: CL10A106KP8NNNC (Samsung 10 uF 0603), required 15

| Listing | Unit | Min / multiple | Order qty | Goods | + shipping | Total |
|---|---|---|---|---|---|---|
| DigiKey 1276-1192-1-ND | 0.32 | 1 / 1 | 15 | 4.80 | 8.99 | 13.79 |
| Mouser 187-CL10A106KP8NNNC | 0.30 | 1 / 1 | 15 | 4.50 | 7.99 | **12.49** |
| LCSC C19702 | 0.09 | 100 / 100 | 100 | 9.00 | 4.50 | 13.50 |

LCSC has the lowest unit price. Costed naively at the required quantity, it would also be cheapest: 15 × 0.09 + 4.50 = 5.85. Its reel multiple forces an order of 100, however, so the correct cheapest offer is **Mouser at 12.49**. LCSC comes second at 13.50 and DigiKey third at 13.79.

For contrast, RC0603FR-0710KL (required 40) also has an LCSC listing with a minimum and multiple of 100. There the packaging does not change the winner: LCSC orders 100 × 0.01 + 4.50 = 5.50, against DigiKey 14.59 and Mouser 14.79.

### c) Cheapest unit vs cheapest total: DRV8833PWPR (Texas Instruments), required 5

| Listing | Unit | Order qty | Goods | + shipping | Total |
|---|---|---|---|---|---|
| DigiKey 296-29434-1-ND | **4.10** | 5 | 20.50 | 8.99 | 29.49 |
| Mouser 595-DRV8833PWPR | 4.25 | 5 | 21.25 | 7.99 | **29.24** |

DigiKey has the lower unit price. Once each distributor's shipping fee is added, Mouser has the lower single-offer total, by 0.25. In a grouped purchase list, shipping is added once per distributor order, so the grouped totals can differ from these single-line estimates.

### d) No offer: RMC-PCB-REVB (JLCPCB), required 5

This catalogue part has no listings. The audit's left join keeps the line and shows **0 offers**, and no estimated cost can be calculated for it.

### Other principal lines (all eligible; single-offer totals)

| Part | Qty | DigiKey | Mouser | LCSC |
|---|---|---|---|---|
| STM32G431CBT6 | 5 | 58.34 | 59.09 | — |
| CL10B104KB8NNNC | 50 | 15.99 | 17.49 | — |
| RC0603FR-0710KL | 40 | 14.59 | 14.79 | 5.50 |
| SN65HVD230DR | 5 | 34.59 | 34.64 | — |
| TPS563200DDCR | 5 | 18.89 | 16.94 | — |
| MBR0520LT1G | 10 | 14.19 | 13.09 | — |
| ABMM-8.000MHZ-B2-T | 5 | 19.24 | 18.09 | — |

## Prepared projects

| Slug | Title | Category | Lines |
|---|---|---|---|
| rover-motor-controller (principal) | Rover Motor Controller | Robotics | 11 |
| weather-station-node | Weather Station Node | IoT | 9 |
| can-imu-breakout | CAN IMU Breakout | Sensors | 6 |
| usb-c-bench-supply | USB-C Bench Supply Module | Power | 7 |
| line-follower-robot | Line Follower Robot Controller | Robotics | 8 |

## Validation performed

We parsed `catalogue.json` with Node (`JSON.parse`) and ran an inline check script, which was not saved. It confirmed the following:

- every listing and project line references a part in `parts`;
- `(distributor, manufacturer, mpn, packaging)` and `(distributor, sku)` are unique;
- packaging values are in the allowed set, prices are two-decimal strings and stock values are integers;
- field lengths are within the contract limits;
- project categories are allowed and each project has 4–12 lines with no duplicate parts;
- every part is used by at least one project.

The same script computed the demo-case figures above.

## Full catalogue and project library (`npm run db:seed`)

The seed also loads a catalogue of about 7,200 further parts and 100 more Marketplace projects, so the app runs at realistic scale (about 10,200 parts and 35,500 listings with the A3 rows). `scripts/lib/catalogue.js` builds it deterministically from source files; nothing is a hand-edited dump.

| Source | What it holds | Parts |
|---|---|---|
| Parametric families in `scripts/lib/catalogue.js` | Yageo RC 1% resistors (0402-1206, E96 + E24, 10 Ohm-1 MOhm), Panasonic ERJ-3EK, Samsung CL and Murata GRM MLCCs (C0G/X7R/X5R with size and voltage limits), Panasonic EEE-FK electrolytics, Bourns SRN/SRR/SRP inductors. Part numbers follow each manufacturer's ordering code, so they decode to the stated value. | ~3,500 |
| `db/seed/catalogue/curated/*.json` | Real IC, module, discrete, connector and electromechanical families (MCUs, regulators, logic, interface, memory, sensors, MOSFETs, diodes, TVS, LEDs, JST/Molex/Hirose connectors, switches, crystals, relays). Written from manufacturer naming schemes, not checked part by part against distributor pages. | ~3,700 |
| `db/seed/catalogue/projects/*.json` | 100 Marketplace BOMs (Robotics, Power, Sensors, Audio, IoT, Tools, Other), plus any parts they use | — |

Listings for these parts are planning data derived from a hash of the part key: one to four distributors from the A3 distributor table, packaging, minimum order and order multiple (cut tape at 1, reels at 2,500-10,000, LCSC in 100s for passives), stock (about 5% out of stock at a given distributor) and lead time. Their `a4_listing_ext.source_type` is `catalogue`; only the hand-checked listings above (`planning_estimate`) carry the "Verified listing" badge. Product links open the distributor's search for the part number.

The seed is additive and idempotent: it reads the existing part and listing keys first, inserts only rows that are missing, never updates or deletes A3 rows or anything created in the app, and a second run inserts nothing. Category names use the singular A3 spelling (Resistor, Capacitor, MCU, Interface IC, ...). Migration `004_catalogue_indexes.sql` adds the Marketplace ordering index; the Parts search and Marketplace return 25 and 48 rows per page with "Show more".

## Sample shoppers and reviews

`scripts/lib/activity.js` adds 359 sample shopper rows to the A3 `customer` table (`@example.org` addresses, no Better Auth account, so they cannot sign in) and about 10,200 reviews on the catalogue parts: parts used in Marketplace projects get 5-24 reviews, about a third of other ICs, discretes and connectors get 1-7, and a few passives get 1-4. Ratings cluster around a per-part quality with some low outliers; text is picked from category-appropriate phrases, and about 18% are rating-only. A3 sample parts keep their original 1,500 reviews. C1 (1-5 stars) and C6 (one review per customer per part) hold by construction, and the seed skips reviews that already exist. The Parts search computes the review summary only for the rows on the current page.
