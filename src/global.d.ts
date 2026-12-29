declare module "spectral.js" {
  export class Color {
    constructor(hex: string);
    readonly OKLab: readonly number[];
    readonly luminance: number;
  }
  export function mix(...pairs: [Color, number][]): Color;
}
declare const TITLE: string;
declare const PAINTINGS: Record<string, string>;
declare const MAMA_TEN: boolean;
declare const MAMA_SEALS: [string, string];
