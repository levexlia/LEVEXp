// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ActivityScreen } from "../daily/ActivityScreen";
import { AfterMission } from "../daily/AfterMission";
import { Milestone } from "../assistant/Milestone";
import type { Goal } from "../api";
import { setLocale } from "./useI18n";

const CYRILLIC = /[А-Яа-яЁё]/;
const goal = { id: "g", title: "my lamp", sphere: "creativity", xpReward: 10, status: "open" } as Goal;

function visibleText(node: HTMLElement): string {
  return (node.innerText || node.textContent || "").replace(/Proof/g, "").replace(/LEVEX/g, "");
}

describe("hebrew first evening has no Cyrillic", () => {
  afterEach(() => {
    cleanup();
    setLocale("ru");
  });

  it("activity, reflection and the level moment stay in Hebrew", () => {
    setLocale("he");
    const activity = render(<ActivityScreen goal={goal} busy={false} reducedMotion onDone={() => {}} onClose={() => {}} />);
    expect(visibleText(activity.container)).not.toMatch(CYRILLIC);
    activity.unmount();
    const after = render(
      <AfterMission
        info={{ goal, awarded: true, gained: 10, canRepeat: true }}
        busy={false}
        onRepeat={async () => null}
        onUndoRepeat={async () => false}
        onReflect={async () => false}
        onClose={() => {}}
      />,
    );
    expect(visibleText(after.container)).not.toMatch(CYRILLIC);
    after.unmount();
    const moment = render(<Milestone level={2} reducedMotion onClose={() => {}} onMap={() => {}} fallbackFocus={{ current: null }} />);
    expect(visibleText(moment.container)).not.toMatch(CYRILLIC);
  });
});
