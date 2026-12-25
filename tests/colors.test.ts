import { describe, expect, test } from "vitest";
import { assignHostHues, hostColor, isDark, mix, surfacesOf } from "../client/colors";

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
    expect(surfacesOf(light, true).base).toBe("#f4f4f5");
    expect(surfacesOf(light, false).base).toBe("#ffffff");
    expect(surfacesOf(dark, true).base).toBe("#181b1a");
  });

  test("keeps the hovered and the open row apart from the background and each other", () => {
    for (const colors of [light, dark]) {
      const { base, hover, active } = surfacesOf(colors, true);
      expect(new Set([base, hover, active]).size).toBe(3);
    }
  });
});

describe("colors", () => {
  test("mixes hex colors and leaves others alone", () => {
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mix("rgb(0,0,0)", "#ffffff", 0.5)).toBe("rgb(0,0,0)");
  });

  test("gives hosts different colors while there are unused ones", () => {
    for (let run = 0; run < 50; run += 1) {
      const ids = ["a", "b", "c", "d"].map((name) => `srv-${run}-${name}`);
      const hues = assignHostHues(ids);
      for (const theme of [true, false])
        expect(new Set(ids.map((id) => hostColor(id, hues, theme))).size).toBe(4);
      expect(assignHostHues([...ids].reverse())).toEqual(hues);
      // A fifth host has to repeat one, and nothing is left without a color.
      expect(assignHostHues([...ids, "srv-z"]).size).toBe(5);
    }
  });

  test("a host has its own shade per theme", () => {
    expect(isDark(dark)).toBe(true);
    const hues = assignHostHues(["srv-a"]);
    expect(hostColor("srv-a", hues, true)).not.toBe(hostColor("srv-a", hues, false));
  });
});
