import { describe, expect, it } from "vitest";
import { clearStoredBookDraft } from "../apps/web/app/composables/useBookDraft";

describe("создание нового комикса", () => {
  it("очищает ссылку и кэш старого черновика, не трогая остальное хранилище", () => {
    const values = new Map([
      ["pt_draft_ref", JSON.stringify({ id: "old-order", token: "old-token" })],
      ["pt_book_draft_v1", JSON.stringify({ heroes: [{ name: "Джесика", photos: [] }] })],
      ["pt_unrelated", "keep"],
    ]);
    const storage = {
      removeItem(key: string) {
        values.delete(key);
      },
    };

    clearStoredBookDraft(storage);

    expect(values.has("pt_draft_ref")).toBe(false);
    expect(values.has("pt_book_draft_v1")).toBe(false);
    expect(values.get("pt_unrelated")).toBe("keep");
  });

  it("переключает превью на выбранный в кабинете черновик", async () => {
    const composable = await import("../apps/web/app/composables/useBookDraft") as {
      selectStoredBookDraft?: (storage: Pick<Storage, "setItem" | "removeItem">, id: string) => void;
    };
    const values = new Map([
      ["pt_draft_ref", JSON.stringify({ id: "other-order", token: "other-token" })],
      ["pt_book_draft_v1", JSON.stringify({ heroes: [{ name: "Другой герой" }] })],
    ]);
    const storage = {
      setItem(key: string, value: string) { values.set(key, value); },
      removeItem(key: string) { values.delete(key); },
    };

    composable.selectStoredBookDraft?.(storage, "chosen-order");

    expect(JSON.parse(values.get("pt_draft_ref") ?? "null")).toEqual({ id: "chosen-order", token: "" });
    expect(values.has("pt_book_draft_v1")).toBe(false);
  });

  it("блокирует мастер только после готового сюжета", async () => {
    const composable = await import("../apps/web/app/composables/useBookDraft") as {
      isStoryCommitted?: (status: string | null | undefined) => boolean;
    };
    expect(composable.isStoryCommitted?.("story_ready")).toBe(true);
    expect(composable.isStoryCommitted?.("story_error")).toBe(false);
    expect(composable.isStoryCommitted?.("writing_story")).toBe(false);
    expect(composable.isStoryCommitted?.(null)).toBe(false);
  });

  it("очищает временный черновик только при выходе из мастера", async () => {
    const composable = await import("../apps/web/app/composables/useBookDraft") as {
      shouldDiscardTemporaryDraftOnLeave?: (from: string, to: string) => boolean;
    };
    expect(composable.shouldDiscardTemporaryDraftOnLeave?.("/create/heroes", "/account")).toBe(true);
    expect(composable.shouldDiscardTemporaryDraftOnLeave?.("/en/create/heroes", "/en/account")).toBe(true);
    expect(composable.shouldDiscardTemporaryDraftOnLeave?.("/create/heroes", "/create/story")).toBe(false);
    expect(composable.shouldDiscardTemporaryDraftOnLeave?.("/create/story", "/preview")).toBe(false);
    expect(composable.shouldDiscardTemporaryDraftOnLeave?.("/account", "/create/occasion")).toBe(false);
  });
});
