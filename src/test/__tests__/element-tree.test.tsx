import { describe, it, expect } from "vitest";
import React from "react";
import { byTestId, byType, findAll, findOne, isElement, textOf } from "../element-tree";

function Child(props: { label?: string; children?: React.ReactNode }) {
  return <span>{props.children}</span>;
}

function Slot(props: { render?: React.ReactNode; actions?: React.ReactNode[]; children?: React.ReactNode }) {
  return <div>{props.children}</div>;
}

const tree = (
  <section data-testid="root">
    <h2 title="not text">Title</h2>
    {["a", 1].map((v) => (
      <Child key={String(v)} label="attr">
        {v}
      </Child>
    ))}
    <Slot
      render={<Child data-testid="rendered">in render</Child>}
      actions={[<button key="x" data-testid="action">act</button>]}
    >
      {null}
      {false}
      {undefined}
      <>
        <b>deep</b>
      </>
    </Slot>
  </section>
);

describe("isElement", () => {
  it("accepts elements and rejects look-alikes", () => {
    expect(isElement(<div />)).toBe(true);
    expect(isElement(<Child />)).toBe(true);
    expect(isElement({ type: "div", props: {} })).toBe(false);
    expect(isElement("div")).toBe(false);
    expect(isElement(null)).toBe(false);
  });
});

describe("findAll / findOne", () => {
  it("finds by type in children, element props and array props, depth first", () => {
    expect(findAll(tree, byType(Child)).map((el) => el.props["data-testid"] ?? el.props.children)).toEqual([
      "a",
      1,
      "rendered",
    ]);
    expect(findAll(tree, byType("button"))).toHaveLength(1);
    expect(findAll(tree, byType("b"))).toHaveLength(1);
  });

  it("does not call child components", () => {
    // Child would render a <span>; the tree only holds the <Child> elements.
    expect(findAll(tree, byType("span"))).toEqual([]);
  });

  it("finds by test id; findOne throws unless exactly one matches", () => {
    expect(findOne(tree, byTestId("action")).type).toBe("button");
    expect(() => findOne(tree, byType(Child), "child")).toThrow("expected exactly one child, found 3");
    expect(() => findOne(tree, byTestId("missing"))).toThrow("found 0");
  });

  it("walks an array of roots", () => {
    expect(findAll([<i key="1" />, [<i key="2" />]], byType("i"))).toHaveLength(2);
  });
});

describe("textOf", () => {
  it("joins the children's strings and numbers, also below element props, by a space", () => {
    expect(textOf(tree)).toBe("Title a 1 in render act deep");
  });

  it("takes a separator", () => {
    expect(textOf(tree, { separator: "\n" })).toBe("Title\na\n1\nin render\nact\ndeep");
  });

  it("never reads attributes as text", () => {
    expect(textOf(<a title="t" aria-label="l" href="/x" />)).toBe("");
    expect(textOf(<Child label="attr" />)).toBe("");
  });

  it("reads a bare string or number", () => {
    expect(textOf("x")).toBe("x");
    expect(textOf(3)).toBe("3");
    expect(textOf(null)).toBe("");
  });
});
