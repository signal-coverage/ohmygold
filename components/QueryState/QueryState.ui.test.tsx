import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { QueryState } from "@/components/QueryState";
import { apiError } from "@/lib/testing/apiError";

const show = (error: unknown) =>
  render(
    <QueryState query={{ data: "Balance 100", error, isFetching: false, refetch: async () => {} }} loadingLabel="Loading" errorTitle="It could not be loaded">
      {(data) => <p>{data}</p>}
    </QueryState>,
  );

describe("QueryState", () => {
  it.each(["FORBIDDEN", "NOT_FOUND", "UNAUTHORIZED"])("stops showing cached data once the server answers %s", (code) => {
    show(apiError("No access.", { code }));
    expect(screen.getByRole("alert")).toHaveTextContent("No access.");
    expect(screen.queryByText("Balance 100")).not.toBeInTheDocument();
  });

  it("keeps cached data when a background refresh fails for another reason", () => {
    show(apiError("Something went wrong.", { code: "INTERNAL_SERVER_ERROR" }));
    expect(screen.getByText("Balance 100")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
