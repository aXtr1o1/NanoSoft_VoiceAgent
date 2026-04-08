import { render, screen } from "@testing-library/react";
import App from "../app/page"; // In Next.js, your main component is usually here
import "@testing-library/jest-dom";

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
