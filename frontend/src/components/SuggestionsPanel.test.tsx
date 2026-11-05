import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { jsonResponse, sampleResult } from "../test/fixtures";
import SuggestionsPanel from "./SuggestionsPanel";

const plan = {
  goal: "Reduce customer churn",
  steps: [
    {
      id: "logistic:churned",
      title: "Predict churned (yes/no)",
      why: "Shows who is likely to leave.",
      action: { tab: "variables", column: "churned", label: "See churned" },
      readiness: "needs_work",
      risks: ["Possible leakage: last_login almost perfectly separates churned."],
      check_first: ["The smaller group is only 12% of rows: judge models by recall and AUC, not accuracy."],
    },
  ],
  note: "The file has no cost column, so savings can't be estimated.",
  configured: true,
  source: "llm",
  model: "test-model",
  fallback_reason: null,
};

describe("SuggestionsPanel", () => {
  it("turns a goal into steps, each with what to check first", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(plan));
    vi.stubGlobal("fetch", fetchMock);
    const onAction = vi.fn();
    const result = sampleResult();
    render(<SuggestionsPanel sessionId={result.session_id} review={result.review} recommendations={result.recommendations} onAction={onAction} />);

    await userEvent.click(screen.getByRole("button", { name: "Reduce customer churn" }));
    const steps = await screen.findByLabelText("Plan");
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/sessions/${result.session_id}/plan`);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ goal: "Reduce customer churn" });
    expect(within(steps).getByText("Plan by test-model, from the analyses this data supports.")).toBeInTheDocument();
    expect(within(steps).getByText(/no cost column/)).toBeInTheDocument();
    expect(within(within(steps).getByRole("list", { name: "Check first" })).getByText(/only 12% of rows/)).toBeInTheDocument();
    expect(within(within(steps).getByRole("list", { name: "Risks" })).getByText(/Possible leakage/)).toBeInTheDocument();
    expect(within(steps).getByText("Needs work first")).toBeInTheDocument();
    await userEvent.click(within(steps).getByRole("button", { name: "See churned" }));
    expect(onAction).toHaveBeenCalledWith(plan.steps[0].action);
  });

  it("lists the top follow-up analyses with the reason from the data, the rest on request", async () => {
    const result = sampleResult();
    expect(result.recommendations.length).toBeGreaterThan(5);
    render(<SuggestionsPanel sessionId="s" review={null} recommendations={result.recommendations} onAction={() => {}} />);
    const list = screen.getByRole("region", { name: "What this data could be used for" });
    const items = () => list.querySelectorAll(".plan-steps > li");
    expect(items()).toHaveLength(5);
    expect(within(list).getByText(result.recommendations[0].why)).toBeInTheDocument();
    await userEvent.click(within(list).getByRole("button", { name: `Show all ${result.recommendations.length}` }));
    expect(items()).toHaveLength(result.recommendations.length);
  });

  it("shows a caution shared by several analyses once, above the list, and keeps the rest on their card", () => {
    const [first, second] = sampleResult().recommendations;
    const shared = "Correlation isn't cause.";
    const recommendations = [
      { ...first, risks: [shared, "Only on the first card."], check_first: [] },
      { ...second, risks: [], check_first: [shared] },
    ];
    render(<SuggestionsPanel sessionId="s" review={null} recommendations={recommendations} onAction={() => {}} />);
    const list = screen.getByRole("region", { name: "What this data could be used for" });
    expect(within(list).getAllByText(shared)).toHaveLength(1);
    expect(within(list).getByRole("list", { name: "Applies to several of these" })).toHaveTextContent(shared);
    expect(within(list).getByRole("list", { name: "Risks" })).toHaveTextContent("Only on the first card.");
  });

  it("shows the server's message when planning fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ detail: "Too many questions." }, 429)));
    render(<SuggestionsPanel sessionId="s" review={null} recommendations={[]} onAction={() => {}} />);
    await userEvent.type(screen.getByRole("textbox", { name: "Your goal" }), "grow sales{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many questions.");
  });

  it("opens with a critical read of the data: verdict, concerns, strengths and limits", () => {
    const result = sampleResult();
    render(<SuggestionsPanel sessionId="s" review={result.review} recommendations={[]} onAction={() => {}} />);
    const read = screen.getByRole("region", { name: "Overall assessment" });
    expect(within(read).getByText(result.review!.verdict)).toHaveClass("verdict", "warning");
    const concerns = within(read).getByRole("list", { name: "Concerns" });
    expect(within(concerns).getAllByRole("listitem")[0]).toHaveTextContent(/^Only 31 rows/);
    expect(within(read).getByRole("list", { name: "Can't conclude" })).toHaveTextContent(/Cause and effect/);
  });
});
