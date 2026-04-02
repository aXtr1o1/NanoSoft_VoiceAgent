import { render, screen } from "@testing-library/react";
import App from "../App";  // adjust path if needed

describe("App Component", () => {

test("renders without crashing", () => {
render(<App />);
});

test("renders some text (example: hello)", () => {
render(<App />);

```
// Change "hello" to something that exists in your App
const textElement = screen.getByText(/hello/i);
expect(textElement).toBeInTheDocument();
```

});

});
