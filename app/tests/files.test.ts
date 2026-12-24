// F52-j: 앱에서 비서가 만든 파일 받기 — 실제 서버·기기에는 닿지 않는다
import { afterEach, describe, expect, it, vi } from "vitest";
const native = vi.hoisted(() => ({ on: false, save: vi.fn(), open: vi.fn() }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => native.on }, registerPlugin: () => native }));
import { client } from "../src/lib/api";
import { fileLabel, openFile } from "../src/lib/files";
import { progressOf } from "../src/lib/wait";

const F = { fileId: "f1", name: "계획.txt", size: 2048, ready: true };
const api = (r: () => Response | Promise<Response>, calls: any[] = []) => client({ server: "https://h", token: "T" }, (async (u: string, i: RequestInit) => { calls.push([u, i]); return r(); }) as any);
afterEach(() => { native.on = false; native.save.mockReset(); native.open.mockReset(); vi.unstubAllGlobals(); });

describe("비서가 만든 파일 받기", () => {
  it("PC·웹: 앱 열쇠로 받아 이름 그대로 저장한다", async () => {
    const a: any = { click: vi.fn() }; const calls: any[] = [];
    vi.stubGlobal("document", { createElement: () => a });
    expect(await api(() => new Response("제주"), calls).saveFile(F)).toBeNull();
    expect(calls[0][0]).toBe("https://h/v1/assistant-files/f1"); expect(calls[0][1].headers.authorization).toBe("Bearer T");
    expect(a.download).toBe("계획.txt"); expect(a.href).toMatch(/^blob:/); expect(a.click).toHaveBeenCalledOnce();
  });
  it("안드로이드: 기기가 바로 받아 저장하고, 저장한 파일을 연다(화면 메모리에 올리지 않음)", async () => {
    native.on = true; native.save.mockResolvedValue({ uri: "content://x" }); const calls: any[] = [];
    expect(await api(() => new Response(""), calls).saveFile(F)).toBe("content://x");
    expect(native.save).toHaveBeenCalledWith({ url: "https://h/v1/assistant-files/f1", token: "T", name: "계획.txt" }); expect(calls).toEqual([]);
    await openFile("content://x"); expect(native.open).toHaveBeenCalledWith({ uri: "content://x" });
  });
  it("보관이 끝난 것과 지금 못 받는 것을 가린다", async () => {
    await expect(api(() => new Response("{}", { status: 404 })).saveFile(F)).rejects.toMatchObject({ code: "gone" });
    await expect(api(() => new Response("{}", { status: 503 })).saveFile(F)).rejects.toMatchObject({ code: "failed" });
    await expect(api(() => { throw new TypeError("x"); }).saveFile(F)).rejects.toMatchObject({ code: "failed" });
    native.on = true; native.save.mockRejectedValue(Object.assign(new Error("x"), { code: "gone" }));
    await expect(api(() => new Response("")).saveFile(F)).rejects.toMatchObject({ code: "gone" });
  });
  it("이름 옆 크기, 끝난 답과 함께 오는 파일", () => {
    expect([F, { ...F, size: 3 * 1048576 }, { ...F, size: null }].map(fileLabel)).toEqual(["계획.txt · 2 KB", "계획.txt · 3.0 MB", "계획.txt"]);
    expect(progressOf({ requestId: "r", status: "completed", errorCode: null, answer: "끝", files: [F] })).toEqual({ state: "done", answer: "끝", files: [F] });
  });
});
