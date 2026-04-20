import { render, screen } from "@testing-library/react";
import App from "../../app/page"; // Next.js app router entry
import "@testing-library/jest-dom";

jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    prefetch: jest.fn(),
    back: jest.fn(),
    forward: jest.fn(),
    refresh: jest.fn(),
  }),
  useSearchParams: () => new URLSearchParams(""),
}));

describe("App Component", () => {
  test("renders without crashing", () => {
    render(<App />);
  });

  test("renders some text", () => {
    render(<App />);
    // This looks for ANY text on the page to verify it's working
    const textElement = screen.queryByRole("main") || screen.queryByText(/./);
    expect(textElement).toBeInTheDocument();
  });
});
