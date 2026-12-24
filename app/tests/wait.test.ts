// F52: 비서를 기다리는 동안의 상태(승인 대기·이유·기다리지 않음)
import { describe, expect, it } from "vitest";
import { client } from "../src/lib/api";
import { failText, progressOf, waitText } from "../src/lib/wait";
import { taskState } from "../src/components/Tasks";

const view = (p: object) => ({ requestId: "r", status: "running", errorCode: null, answer: null, ...p });

describe("비서 기다리기", () => {
  it("승인 대기와 그만두기 가능은 진행 중에만, 끝난 상태는 하나로", () => {
    expect(progressOf(view({ waiting: "approval", canStopWaiting: true }))).toEqual({ waiting: true, canStopWaiting: true });
    expect(progressOf(view({ waiting: null }))).toEqual({ waiting: false, canStopWaiting: false });
    expect(progressOf(view({ status: "abandoned" }))).toEqual({ state: "abandoned" });
    expect(progressOf(view({ status: "failed", errorCode: "assistant_failed", reason: "구독 끝" }))).toEqual({ state: "failed", errorCode: "assistant_failed", reason: "구독 끝" });
    expect(progressOf(view({ status: "completed", answer: null }))).toEqual({ state: "done", answer: "" });
  });
  it("실패 글에는 비서가 알린 이유가 있을 때만 덧붙인다", () => {
    expect(failText("assistant_failed", "구독 끝")).toMatch(/비서가 알린 이유: 구독 끝/);
    expect(failText("assistant_failed", null)).not.toMatch(/이유:/);
  });
  it("예상 시간은 읽기 쉬운 단위로", () => {
    expect([90, 600, 7200].map(waitText)).toEqual(["90초", "10분", "2시간"]);
  });
  it("작업 상태 글", () => {
    expect(taskState({ status: "abandoned", stopRequested: false })).toBe("기다리지 않음");
    expect(taskState({ status: "running", stopRequested: false, waiting: "approval" })).toBe("승인 대기");
    expect(taskState({ status: "running", stopRequested: true, canStopWaiting: true })).toBe("실행 중");
  });
  it("그만두기는 그 요청에만 보낸다", async () => {
    const calls: string[] = [];
    await client({ server: "https://h", token: "t", deviceId: "d" }, (async (u: string, i: RequestInit) => { calls.push(`${i.method} ${u}`); return new Response("{}", { status: 200, headers: { "content-type": "application/json" } }); }) as any).stopWaiting("r1");
    expect(calls).toEqual(["POST https://h/v1/requests/r1/stop-waiting"]);
  });
});
