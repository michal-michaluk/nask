import { Color } from "three";

/**
 * OKLab colour interpolation (Björn Ottosson's perceptually-uniform space).
 */

type Lab = { l: number; a: number; b: number };

function srgbToOkLab(c: Color): Lab {
  const r = c.r;
  const g = c.g;
  const b = c.b;
  const l = 0.412_221_470_8 * r + 0.536_332_536_3 * g + 0.051_445_992_9 * b;
  const m = 0.211_903_498_2 * r + 0.680_699_545_1 * g + 0.107_396_956_6 * b;
  const s = 0.088_302_461_9 * r + 0.281_718_837_6 * g + 0.629_978_700_5 * b;
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  return {
    l: 0.210_454_255_3 * l_ + 0.793_617_785 * m_ - 0.004_072_046_8 * s_,
    a: 1.977_998_495_1 * l_ - 2.428_592_205 * m_ + 0.450_593_709_9 * s_,
    b: 0.025_904_037_1 * l_ + 0.782_771_766_2 * m_ - 0.808_675_766 * s_,
  };
}

function okLabToSrgb(lab: Lab): Color {
  const l_ =
    lab.l + 0.396_337_777_4 * lab.a + 0.215_803_757_3 * lab.b;
  const m_ =
    lab.l - 0.105_561_345_8 * lab.a - 0.063_854_172_8 * lab.b;
  const s_ =
    lab.l - 0.089_484_177_5 * lab.a - 1.291_485_548 * lab.b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return new Color(
    4.076_741_662_1 * l - 3.307_711_591_3 * m + 0.230_969_929_2 * s,
    -1.268_438_004_6 * l + 2.609_757_401_1 * m - 0.341_319_396_5 * s,
    -0.004_196_086_3 * l - 0.703_418_614_7 * m + 1.707_614_701 * s,
  );
}

/** Perceptually-uniform lerp from -> to by t (0..1), written into `out`. */
export function okLabLerp(out: Color, from: Color, to: Color, t: number): Color {
  const a = srgbToOkLab(from);
  const b = srgbToOkLab(to);
  const mix = okLabToSrgb({
    l: a.l + (b.l - a.l) * t,
    a: a.a + (b.a - a.a) * t,
    b: a.b + (b.b - a.b) * t,
  });
  return out.copy(mix);
}
