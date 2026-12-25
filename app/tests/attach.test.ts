// F52-l: 앱에서 비서에게 파일 보내기 — 실제 서버·기기에는 닿지 않는다
import { describe, expect, it, vi } from "vitest";
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false }, registerPlugin: () => ({}) }));
import { client } from "../src/lib/api";
import { addFiles, canAttach } from "../src/lib/attach";

const f = (name: string, size = 3, type = "application/pdf") => { const x = new File(["x"], name, { type }); Object.defineProperty(x, "size", { value: size }); return x; };
const api = (r: (u: string, i: RequestInit) => Response, calls: any[] = []) => client({ server: "https://h", token: "T" }, (async (u: string, i: RequestInit) => { calls.push([u, i]); return r(u, i); }) as any);

describe("비서에게 파일 보내기", () => {
  it("올린 번호를 질문과 함께 보낸다. 이름은 한글도 그대로, 종류를 모르면 서버가 정하게 한다", async () => {
    const calls: any[] = []; const a = api((u) => (/files$/.test(u) ? Response.json({ fileId: "f" + calls.length }, { status: 201 }) : Response.json({ requestId: "r1" }, { status: 202 })), calls);
    const one = f("여행 계획.pdf"); const ids = await a.upload("c1", [one, f("a.xyz", 3, "")]); expect(ids).toEqual(["f1", "f2"]);
    expect(calls[0][0]).toBe("https://h/v1/conversations/c1/files"); expect(calls[0][1].body).toBe(one);
    expect(calls[0][1].headers).toEqual({ authorization: "Bearer T", "content-type": "application/pdf", "x-ieon-file": encodeURIComponent("여행 계획.pdf") });
    expect(calls[1][1].headers["content-type"]).toBe("application/octet-stream");
    expect(await a.ask("c1", "", "app-12345678", ids)).toBe("r1"); expect(JSON.parse(calls[2][1].body)).toEqual({ question: "", files: ["f1", "f2"] });
    await a.ask("c1", "글", "app-12345678"); expect(JSON.parse(calls[3][1].body)).toEqual({ question: "글" });
  });
  it("하나라도 올리지 못하면 멈추고 까닭과 파일 이름을 준다", async () => {
    const calls: any[] = []; const a = api(() => (calls.length === 2 ? Response.json({ error: "assistant_file_type" }, { status: 415 }) : Response.json({ fileId: "f" }, { status: 201 })), calls);
    await expect(a.upload("c1", [f("a.pdf"), f("b.zip"), f("c.pdf")])).rejects.toMatchObject({ code: "assistant_file_type", file: "b.zip" }); expect(calls.length).toBe(2);
    await expect(client({ server: "https://h", token: "T" }, (async () => { throw new TypeError("x"); }) as any).upload("c1", [f("a.pdf")])).rejects.toMatchObject({ code: "network" });
  });
  it("한 번에 10개·합계 20MB까지. 넘으면 앞서 고른 것을 그대로 둔다", () => {
    const ten = Array.from({ length: 10 }, (_, i) => f(`${i}`)); expect(addFiles([], ten)).toEqual({ files: ten, error: null }); expect(addFiles(ten, [f("x")])).toEqual({ files: ten, error: "assistant_files_many" });
    const big = [f("a", 20 * 1048576)]; expect(addFiles([], big).error).toBeNull(); expect(addFiles(big, [f("b", 1)])).toEqual({ files: big, error: "assistant_files_big" });
    expect(addFiles([], [f("빈", 0)])).toEqual({ files: [], error: "file_empty" });
  });
  it("비서 대화에만 단추가 보이고, 예전 서버·다른 대화에는 없다", () => {
    const c = { conversationId: "c", label: "", engine: "itmaru_a2a", deviceOnline: true, busy: false, attention: 0 };
    expect([{ ...c, takesFiles: true }, { ...c, takesFiles: false }, c].map(canAttach)).toEqual(["yes", "no", "hidden"]);
  });
});
