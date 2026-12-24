export const BAND_H = 26;

const FIELD_ROWS = 5;
const FLASH_S = 1.45;
const FLOW_S = 4;
const SURFACE_S = 0.15;
const FLOW_CLUSTERS = 9;
const FLOW_ROW_SHIFT = 0.03;
const FLOW_JITTER = 0.05;
const PEAK_APEX_SHARE = 62;
const PEAK_SHARE_SPREAD = 22;
const GLOW_PEAK = 0.9;
const FLOW_PEAK = 0.95;

export type Channels = [number, number, number];

type Curve = readonly [number, number, number, number];

const STANDARD_CURVE: Curve = [0.25, 0.1, 0.25, 1];
const IN_OUT_CURVE: Curve = [0.42, 0, 0.58, 1];

export interface FieldBlock {
  x: number;
  y: number;
  size: number;
  peak: number;
  flashDelay: number;
  flashDur: number;
  entrance: number;
  flowOffset: number;
  flowStrength: number;
  fade: number;
}

export interface FieldGrid {
  widthDev: number;
  heightDev: number;
  dpr: number;
  blocks: FieldBlock[];
}

function cellUnit(row: number, col: number, seed: number): number {
  let hash = Math.imul(row + 1, 0x9e3779b1) ^ Math.imul(col + 1, 0x85ebca6b) ^ Math.imul(seed + 1, 0x27d4eb2f);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2545f491);
  hash ^= hash >>> 13;
  return (hash >>> 0) / 4294967296;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function bezierAt(t: number, first: number, second: number): number {
  const rest = 1 - t;
  return 3 * rest * rest * t * first + 3 * rest * t * t * second + t * t * t;
}

function easeAt(curve: Curve, progress: number): number {
  const x = Math.min(1, Math.max(0, progress));
  if (x === 0 || x === 1) return x;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 24; step += 1) {
    const mid = (low + high) / 2;
    if (bezierAt(mid, curve[0], curve[2]) < x) low = mid;
    else high = mid;
  }
  return bezierAt((low + high) / 2, curve[1], curve[3]);
}

function flowStrength(row: number, col: number, fx: number): number {
  const cluster = Math.min(FLOW_CLUSTERS - 1, Math.floor(fx * FLOW_CLUSTERS));
  const coarse = cellUnit(cluster, row, 6);
  const fine = cellUnit(row, col, 7);
  const gate = coarse * 0.4 + fine * 0.6;
  return 0.04 + smoothstep(0.46, 0.58, gate) * 0.92;
}

function cellFade(fx: number): number {
  if (fx <= 0.05) return 0;
  if (fx >= 0.75) return 1;
  const t = (fx - 0.05) / 0.7;
  return t * t * (3 - 2 * t);
}

export function solveField(widthDev: number, dpr: number): FieldGrid {
  const gap = Math.max(1, Math.round(dpr));
  const margin = Math.max(1, Math.round(0.5 * dpr));
  const heightDev = Math.round(BAND_H * dpr);
  const size = Math.max(3, Math.floor((heightDev - 2 * margin - (FIELD_ROWS - 1) * gap) / FIELD_ROWS));
  const cols = Math.max(1, Math.floor((widthDev + gap) / (size + gap)));
  const restX = widthDev - (cols * size + (cols - 1) * gap);
  const restY = heightDev - (FIELD_ROWS * size + (FIELD_ROWS - 1) * gap);
  const left = Math.floor(restX / 2);
  const top = Math.floor(restY / 2);
  const blocks: FieldBlock[] = [];
  for (let row = 0; row < FIELD_ROWS; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const fx = cols > 1 ? col / (cols - 1) : 1;
      blocks.push({
        x: left + col * (size + gap),
        y: top + row * (size + gap),
        size,
        peak: (100 - (PEAK_APEX_SHARE - cellUnit(row, col, 1) * PEAK_SHARE_SPREAD)) / 100,
        flashDelay: cellUnit(row, col, 2) * FLASH_S * 0.95 + FLASH_S * 0.21,
        flashDur: FLASH_S * (0.92 + cellUnit(row, col, 3) * 0.16),
        entrance: (1 - fx) * FLASH_S * 0.31 + cellUnit(row, col, 4) * FLASH_S * 0.055,
        flowOffset: fx * FLOW_S + row * FLOW_S * FLOW_ROW_SHIFT + cellUnit(row, col, 5) * FLOW_S * FLOW_JITTER,
        flowStrength: flowStrength(row, col, fx),
        fade: cellFade(fx),
      });
    }
  }
  return { widthDev, heightDev, dpr, blocks };
}

function flashEnvelope(progress: number): number {
  if (progress < 0.14) return 0;
  if (progress < 0.2) return easeAt(IN_OUT_CURVE, (progress - 0.14) / 0.06);
  if (progress <= 0.34) return 1;
  if (progress >= 1) return 0;
  return 1 - easeAt(IN_OUT_CURVE, (progress - 0.34) / 0.66);
}

export function arrivalPhase(t: number, entrance: number): number {
  return (t - entrance) / SURFACE_S;
}

export function arrivalRise(phase: number): number {
  if (phase <= 0) return 0;
  if (phase >= 1) return 1;
  return easeAt(STANDARD_CURVE, phase);
}

export function arrivalGlow(phase: number): number {
  if (phase <= 0 || phase >= 1) return 0;
  if (phase < 0.3) return GLOW_PEAK * easeAt(STANDARD_CURVE, phase / 0.3);
  return GLOW_PEAK * (1 - easeAt(STANDARD_CURVE, (phase - 0.3) / 0.7));
}

function flowEnvelope(progress: number, strength: number): number {
  const peak = strength * FLOW_PEAK;
  if (progress < 0.03) return peak * (progress / 0.03);
  if (progress < 0.06) return peak * (1 - (progress - 0.03) / 0.03);
  return 0;
}

export function flashAt(block: FieldBlock, t: number): number {
  let progress = ((t - block.flashDelay) / block.flashDur) % 1;
  if (progress < 0) progress += 1;
  return block.peak * flashEnvelope(progress);
}

export function flowAt(block: FieldBlock, t: number): number {
  let progress = ((t + block.flowOffset) / FLOW_S) % 1;
  if (progress < 0) progress += 1;
  return flowEnvelope(progress, block.flowStrength);
}

export function fieldBlockRadius(grid: FieldGrid): number {
  const first = grid.blocks[0];
  if (first === undefined) return 0;
  return Math.min(Math.max(1, Math.round(grid.dpr)), first.size / 2);
}

export function hexChannels(value: string): Channels | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value.trim());
  if (!match) return null;
  return [Number.parseInt(match[1], 16), Number.parseInt(match[2], 16), Number.parseInt(match[3], 16)];
}

export function apexFlashColor(value: string): string {
  const channels = hexChannels(value);
  if (!channels) return "#ffffff";
  const flash = channels.map((channel) => Math.round(channel * 0.52 + 255 * 0.48));
  return `#${flash.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

export function buildFieldPalette(accent: Channels, flash: Channels): string[] {
  const palette = new Array<string>(256);
  for (let i = 0; i <= 255; i += 1) {
    const share = i / 255;
    const red = Math.round(accent[0] + (flash[0] - accent[0]) * share);
    const green = Math.round(accent[1] + (flash[1] - accent[1]) * share);
    const blue = Math.round(accent[2] + (flash[2] - accent[2]) * share);
    palette[i] = `rgb(${red} ${green} ${blue})`;
  }
  return palette;
}
