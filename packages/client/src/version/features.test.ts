import { describe, expect, it } from "vitest";

import {
  evaluateFeatures,
  featureAvailability,
  featureImplies,
  FEATURE_NAMES,
  FEATURE_RULES,
  type FeatureName,
  type FeatureRule,
  ruleGap,
} from "./features";
import { KNOWN_RANGE } from "./known-range";
import { createServerProfile } from "./profile";
import { parseTag } from "./tag";

const RULES: ReadonlyArray<FeatureRule> = Object.values(FEATURE_RULES);

const ALL_TOKEN_FEATURES: Record<string, boolean> = Object.fromEntries(
  RULES.flatMap((rule) => (rule.tokenFeature === undefined ? [] : [[rule.tokenFeature, true]])),
);

function ruleFor(name: FeatureName): FeatureRule {
  return FEATURE_RULES[name];
}

// A token-gated rule may hold on every major in the window; the token, not the major, is what
// turns it off.
const VERSION_GATED_NAMES = FEATURE_NAMES.filter(
  (name) => ruleFor(name).tokenFeature === undefined,
);

// Every effective major `createServerProfile` can produce: the window itself plus the slot a
// newer or unparseable server lands in.
function effectiveMajors(): number[] {
  const majors: number[] = [];
  for (let major = KNOWN_RANGE.min; major <= KNOWN_RANGE.max + 1; major += 1) {
    majors.push(major);
  }
  return majors;
}

function outcomesAcrossWindow(name: FeatureName): Set<boolean> {
  return new Set(
    effectiveMajors().map((major) => evaluateFeatures(major, ALL_TOKEN_FEATURES)[name]),
  );
}

describe("FEATURE_RULES", () => {
  it.each(VERSION_GATED_NAMES)("%s is not constant across the known window", (name) => {
    expect(outcomesAcrossWindow(name)).toEqual(new Set([false, true]));
  });

  it("names every feature after a behaviour, never a version", () => {
    expect(FEATURE_NAMES.filter((name) => /v\d{2}/i.test(name))).toEqual([]);
  });
});

describe("evaluateFeatures", () => {
  it("turns a `since` rule on from that major and keeps it on above", () => {
    expect(evaluateFeatures(60, null).transformTargetTableId).toBe(false);
    expect(evaluateFeatures(61, null).transformTargetTableId).toBe(true);
    expect(evaluateFeatures(99, null).transformTargetTableId).toBe(true);
  });

  it("turns an `until` rule off past its last major", () => {
    expect(evaluateFeatures(60, null).transformTargetTableLinkedOnCreate).toBe(false);
    expect(evaluateFeatures(61, null).transformTargetTableLinkedOnCreate).toBe(true);
    expect(evaluateFeatures(62, null).transformTargetTableLinkedOnCreate).toBe(false);
  });

  it("holds a `tokenFeature` rule only when the server grants that feature", () => {
    expect(evaluateFeatures(61, null).library).toBe(false);
    expect(evaluateFeatures(61, { library: false }).library).toBe(false);
    expect(evaluateFeatures(61, { library: true }).library).toBe(true);
    expect(evaluateFeatures(58, { library: true }).library).toBe(false);
  });
});

describe("the data-test database checks", () => {
  it.each([
    ["v1.65.8", false, false],
    ["v1.66.1", true, false],
    ["v1.67.0", true, true],
  ] as const)(
    "on a licensed %s server: checks %s, snake-case refusal %s",
    (tag, checks, snakeCase) => {
      const { features } = createServerProfile({
        edition: "ee",
        version: parseTag(tag),
        date: null,
        hash: null,
        tokenFeatures: { "transforms-testing": true },
      });
      expect([features.dataTestsNeedWritableConnection, features.databaseRefusalSnakeCase]).toEqual(
        [checks, snakeCase],
      );
    },
  );
});

describe("ruleGap", () => {
  const gated: FeatureRule = { since: 60, until: 62, tokenFeature: "remote_sync" };

  it("answers null when the major and the token both satisfy the rule", () => {
    expect(ruleGap(gated, 61, { remote_sync: true })).toBeNull();
  });

  it("names the version below `since` before it looks at the token", () => {
    expect(ruleGap(gated, 59, null)).toEqual({ kind: "version" });
    expect(ruleGap(gated, 59, { remote_sync: true })).toEqual({ kind: "version" });
  });

  it("names the version past `until`", () => {
    expect(ruleGap(gated, 63, { remote_sync: true })).toEqual({ kind: "ended", until: 62 });
  });

  it("names the token the server does not grant once the major fits", () => {
    expect(ruleGap(gated, 61, null)).toEqual({ kind: "token", tokenFeature: "remote_sync" });
    expect(ruleGap(gated, 61, { remote_sync: false })).toEqual({
      kind: "token",
      tokenFeature: "remote_sync",
    });
  });

  it("never names a token for a rule that has none", () => {
    expect(ruleGap({ since: 59 }, 61, null)).toBeNull();
  });
});

describe("featureAvailability", () => {
  it.each([
    ["fieldDataSensitivity", "v64+"],
    ["dashboardSubscriptionFilters", "token dashboard_subscription_filters"],
    ["transformTests", "v65+, token transforms-testing"],
    ["transformTargetTableLinkedOnCreate", "v61 only"],
    ["fieldRemappingAppendsDisplayColumns", "up to v59"],
  ] as const)("says where %s holds as %s", (feature, text) => {
    expect(featureAvailability(feature)).toBe(text);
  });
});

describe("featureImplies", () => {
  it.each([
    ["remoteSyncRemoteChanges", "remoteSync", true],
    ["remoteSync", "remoteSyncRemoteChanges", false],
    ["transformTests", "transforms", true],
    ["transformTargetTableLinkedOnCreate", "transformTargetTableId", true],
    ["remoteSyncChangesCache", "remoteSyncRemoteChanges", true],
    ["remoteSyncRemoteChanges", "remoteSyncChangesCache", false],
    ["remoteSyncTaskOutcome", "remoteSyncMerge", false],
  ] as const)("says whether %s implies %s: %s", (feature, other, implies) => {
    expect(featureImplies(feature, other)).toBe(implies);
  });
});
