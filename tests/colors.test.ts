import { describe, expect, test } from "vitest";
import { hostColor, isDark, mix, surfacesOf } from "../client/colors";

type Colors = Parameters<typeof surfacesOf>[0];
const light = {
  surface0: "#ffffff",
  surface2: "#f4f4f5",
  foreground: "#09090b",
  foregroundMuted: "#71717a",
} as Colors;
const dark = {
  surface0: "#181b1a",
  surface2: "#272a29",
  foreground: "#fafafa",
  foregroundMuted: "#a1a5a4",
} as Colors;

describe("surfacesOf", () => {
  test("uses the sidebar's color in the sidebar and the page's elsewhere", () => {
    expect(surfacesOf(light, true, false).base).toBe("#f4f4f5");
    expect(surfacesOf(light, false, false).base).toBe("#ffffff");
    expect(surfacesOf(dark, true, false).base).toBe("#181b1a");
  });

  test("uses the page's color in the sidebar that covers the page on phones", () => {
    expect(surfacesOf(light, true, true).base).toBe("#ffffff");
    expect(surfacesOf(dark, true, true).base).toBe("#181b1a");
  });

  test("keeps the hovered and the open row apart from the background and each other", () => {
    for (const colors of [light, dark]) {
      const { base, hover, active } = surfacesOf(colors, true, false);
      expect(new Set([base, hover, active]).size).toBe(3);
    }
  });
});

describe("colors", () => {
  test("mixes hex colors and leaves others alone", () => {
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mix("rgb(0,0,0)", "#ffffff", 0.5)).toBe("rgb(0,0,0)");
  });

  test("hosts share a color only when there are more hosts than colors", () => {
    expect(isDark(dark)).toBe(true);
    const ids = ["a", "b", "c", "d", "e"];
    for (const theme of [true, false]) {
      const colors = ids.map((id) => hostColor(id, ids, theme));
      expect(new Set(colors.slice(0, 4)).size).toBe(4);
      expect(colors[4]).toBe(colors[0]);
    }
    expect(hostColor("a", ids, true)).not.toBe(hostColor("a", ids, false));
  });
});
