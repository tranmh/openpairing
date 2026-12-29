import { describe, it, expect, vi } from "vitest";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { byTestId, byType, expandTree, findAll, findOne, mountComponent, textOf } from "../component-harness";

/**
 * The component harness itself (src/test/component-harness.ts): what it
 * simulates of React for ONE mounted component, on small inline components.
 */

vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);

const click = (tree: unknown, testId: string) =>
  (findOne(tree, byTestId(testId)).props.onClick as () => void)();

describe("state", () => {
  function Counter({ start }: { start: number }) {
    const [n, setN] = useState(start);
    return (
      <div>
        <span data-testid="value">{n}</span>
        <button data-testid="inc" onClick={() => setN(n + 1)} />
        <button
          data-testid="twice"
          onClick={() => {
            setN((v) => v + 1);
            setN((v) => v + 1);
          }}
        />
      </div>
    );
  }

  it("persists across render() and shows in the markup and the tree", () => {
    const m = mountComponent(Counter, { start: 5 });
    const first = m.render();
    expect(first.html).toContain(">5<");
    click(first.tree, "inc");
    const second = m.render();
    expect(textOf(findOne(second.tree, byTestId("value")))).toBe("6");
    expect(second.html).toContain(">6<");
    expect(m.slots).toEqual([6]);
    expect(m.setterCalls).toEqual([{ slot: 0, value: 6 }]);
  });

  it("applies updater functions in order, to the latest value", () => {
    const m = mountComponent(Counter, { start: 0 });
    click(m.render().tree, "twice");
    expect(m.render().html).toContain(">2<");
  });

  it("calls a lazy initializer once, and ignores a changed initial value (like React)", () => {
    const init = vi.fn(() => "first");
    function Lazy({ seed }: { seed: string }) {
      const [a] = useState(init);
      const [b] = useState(seed);
      return <p>{a + b}</p>;
    }
    const m = mountComponent(Lazy, { seed: "x" });
    m.render();
    expect(m.render({ seed: "y" }).html).toBe("<p>firstx</p>");
    expect(init).toHaveBeenCalledTimes(1);
  });

  it("hands out the same setter on every render", () => {
    const setters: unknown[] = [];
    function Probe() {
      const [, set] = useState(0);
      setters.push(set);
      return null;
    }
    const m = mountComponent(Probe, {});
    m.render();
    m.render();
    expect(setters[0]).toBe(setters[1]);
  });

  it("useReducer keeps its state and has a stable dispatch", () => {
    function Steps() {
      const [n, dispatch] = useReducer((s: number, a: "up" | "down") => (a === "up" ? s + 1 : s - 1), 10);
      return <button data-testid="up" onClick={() => dispatch("up")}>{n}</button>;
    }
    const m = mountComponent(Steps, {});
    click(m.render().tree, "up");
    click(m.render().tree, "up");
    expect(m.render().html).toContain(">12<");
  });

  it("re-runs the component when it sets state during render, until it settles", () => {
    // The "adjust state while rendering" pattern (player-search-modal,
    // event-search-field): React discards the output and renders again.
    function Follow({ value }: { value: string }) {
      const [prev, setPrev] = useState(value);
      const [changes, setChanges] = useState(0);
      if (value !== prev) {
        setPrev(value);
        setChanges((c) => c + 1);
      }
      return <p data-testid="out">{`${prev}:${changes}`}</p>;
    }
    const m = mountComponent(Follow, { value: "a" });
    expect(m.render().html).toBe('<p data-testid="out">a:0</p>');
    const { html, tree } = m.render({ value: "b" });
    expect(html).toBe('<p data-testid="out">b:1</p>');
    expect(textOf(tree)).toBe("b:1");
    // Settled: rendering again changes nothing.
    expect(m.render().html).toBe('<p data-testid="out">b:1</p>');
  });

  it("fails on a render that keeps setting state", () => {
    function Loop() {
      const [n, setN] = useState(0);
      setN(n + 1);
      return null;
    }
    expect(() => mountComponent(Loop, {}).render()).toThrow(/Too many re-renders/);
  });
});

describe("effects", () => {
  const log: string[] = [];

  function Effects({ dep }: { dep: string }) {
    useEffect(() => {
      log.push("mount-once");
      return () => {
        log.push("cleanup-once");
      };
    }, []);
    useEffect(() => {
      log.push(`dep:${dep}`);
      return () => {
        log.push(`cleanup:${dep}`);
      };
    }, [dep]);
    useEffect(() => {
      log.push("every");
    });
    return null;
  }

  it("never run on their own: runEffects() runs the last render's effects", () => {
    log.length = 0;
    const m = mountComponent(Effects, { dep: "a" });
    m.render();
    expect(log).toEqual([]);
    m.runEffects();
    expect(log).toEqual(["mount-once", "dep:a", "every"]);
    m.runEffects(); // nothing left to run
    expect(log).toHaveLength(3);
  });

  it("re-run when their dependencies change, after the previous cleanup", () => {
    log.length = 0;
    const m = mountComponent(Effects, { dep: "a" });
    m.render();
    m.runEffects();
    log.length = 0;
    m.render({ dep: "a" });
    m.runEffects();
    expect(log).toEqual(["every"]);
    log.length = 0;
    m.render({ dep: "b" });
    m.runEffects();
    expect(log).toEqual(["cleanup:a", "dep:b", "every"]);
  });

  it("compares with the dependencies of the effect that last ran", () => {
    log.length = 0;
    const m = mountComponent(Effects, { dep: "a" });
    m.render();
    m.runEffects();
    log.length = 0;
    m.render({ dep: "b" }); // not run
    m.render({ dep: "a" }); // back to what ran: nothing to do but "every"
    m.runEffects();
    expect(log).toEqual(["every"]);
  });

  it("run every cleanup on unmount", () => {
    log.length = 0;
    const m = mountComponent(Effects, { dep: "a" });
    m.render();
    m.runEffects();
    log.length = 0;
    m.unmount();
    expect(log.sort()).toEqual(["cleanup-once", "cleanup:a"]);
    expect(() => m.render()).toThrow(/unmounted/);
  });

  it("run after every render with { autoRunEffects: true }", () => {
    log.length = 0;
    const m = mountComponent(Effects, { dep: "a" }, { autoRunEffects: true });
    m.render();
    expect(log).toEqual(["mount-once", "dep:a", "every"]);
  });

  it("are recorded once per render, also when the render re-ran for a state update", () => {
    const ran = vi.fn();
    function Adjusting({ value }: { value: number }) {
      const [prev, setPrev] = useState(-1);
      if (prev !== value) setPrev(value);
      useEffect(() => {
        ran(prev);
      }, [prev]);
      return null;
    }
    const m = mountComponent(Adjusting, { value: 3 });
    m.render();
    m.runEffects();
    expect(ran.mock.calls).toEqual([[3]]);
  });

  it("an effect that throws fails the caller", () => {
    function Throws() {
      useEffect(() => {
        throw new Error("boom in effect");
      }, []);
      return null;
    }
    const m = mountComponent(Throws, {});
    m.render();
    expect(() => m.runEffects()).toThrow("boom in effect");
  });

  it("state an effect sets shows on the next render", () => {
    function Loads() {
      const [v, setV] = useState("loading");
      useEffect(() => setV("loaded"), []);
      return <p>{v}</p>;
    }
    const m = mountComponent(Loads, {});
    m.render();
    m.runEffects();
    expect(m.render().html).toBe("<p>loaded</p>");
  });
});

describe("refs, memos and callbacks", () => {
  it("useRef keeps one object across renders", () => {
    function Clicks() {
      const ref = useRef(0);
      return <button data-testid="b" onClick={() => (ref.current += 1)} />;
    }
    const m = mountComponent(Clicks, {});
    click(m.render().tree, "b");
    click(m.render().tree, "b");
    m.render();
    expect(m.refs.map((r) => r.current)).toEqual([2]);
  });

  it("useMemo / useCallback hit the cache for equal deps and recompute when they change", () => {
    const factory = vi.fn((n: number) => ({ doubled: n * 2 }));
    const seen: Array<{ memo: unknown; cb: unknown }> = [];
    function Memo({ n }: { n: number }) {
      const memo = useMemo(() => factory(n), [n]);
      const cb = useCallback(() => n, [n]);
      seen.push({ memo, cb });
      return null;
    }
    const m = mountComponent(Memo, { n: 1 });
    m.render();
    m.render({ n: 1 });
    expect(factory).toHaveBeenCalledTimes(1);
    expect(seen[1].memo).toBe(seen[0].memo);
    expect(seen[1].cb).toBe(seen[0].cb);
    m.render({ n: 2 });
    expect(factory).toHaveBeenCalledTimes(2);
    expect(seen[2].memo).toEqual({ doubled: 4 });
    expect(seen[2].cb).not.toBe(seen[1].cb);
  });

  it("useMemo without deps recomputes every render", () => {
    const factory = vi.fn(() => 1);
    function NoDeps() {
      useMemo(factory, undefined as unknown as []);
      return null;
    }
    const m = mountComponent(NoDeps, {});
    m.render();
    m.render();
    expect(factory).toHaveBeenCalledTimes(2);
  });
});

describe("custom hooks, real React hooks, children", () => {
  function useToggle() {
    const [on, setOn] = useState(false);
    return { on, toggle: () => setOn((v) => !v) };
  }

  it("a custom hook's state lives in the host", () => {
    function Switch() {
      const { on, toggle } = useToggle();
      return <button data-testid="t" onClick={toggle}>{on ? "on" : "off"}</button>;
    }
    const m = mountComponent(Switch, {});
    click(m.render().tree, "t");
    expect(m.render().html).toContain(">on<");
    expect(m.slots).toEqual([true]);
  });

  it("useId gives the same id on every render and wires label to input", () => {
    function Field() {
      const id = useId();
      return (
        <>
          <label htmlFor={id}>Name</label>
          <input id={id} />
        </>
      );
    }
    const m = mountComponent(Field, {});
    const first = m.render();
    const id = findOne(first.tree, byType("input")).props.id as string;
    expect(id).toBeTruthy();
    expect(first.html).toContain(`for="${id}"`);
    expect(findOne(m.render().tree, byType("input")).props.id).toBe(id);
  });

  it("useContext reads the context (the default: the mounted component is the root)", () => {
    const Theme = createContext("light");
    function Themed() {
      return <p>{useContext(Theme)}</p>;
    }
    expect(mountComponent(Themed, {}).render().html).toBe("<p>light</p>");
  });

  it("child components render for real but keep their own per-render state", () => {
    function Child() {
      const [v] = useState("child-state");
      return <i>{v}</i>;
    }
    function Parent() {
      const [v] = useState("parent-state");
      return (
        <div>
          {v}
          <Child />
        </div>
      );
    }
    const m = mountComponent(Parent, {});
    expect(m.render().html).toBe("<div>parent-state<i>child-state</i></div>");
    expect(m.slots).toEqual(["parent-state"]);
  });
});

describe("expandTree: the controls child components render", () => {
  function Leaf({ onPick, children }: { onPick: (v: string) => void; children?: React.ReactNode }) {
    return <select onChange={(e) => onPick(e.target.value)}>{children}</select>;
  }
  function Row({ label, onPick }: { label: string; onPick: (v: string) => void }) {
    const [prefix] = useState("row:");
    return (
      <tr>
        <td>
          {prefix}
          {label}
        </td>
        <td>
          <Leaf onPick={onPick}>
            <option>x</option>
          </Leaf>
        </td>
      </tr>
    );
  }
  function Table({ rows, onPick, footer }: { rows: string[]; onPick: (v: string) => void; footer?: React.ReactNode }) {
    return (
      <table>
        <tbody>
          {rows.map((r) => (
            <Row key={r} label={r} onPick={(v) => onPick(`${r}=${v}`)} />
          ))}
        </tbody>
        {footer}
      </table>
    );
  }
  function View() {
    const [picked, setPicked] = useState<string[]>([]);
    return (
      <div>
        <Table rows={["a", "b"]} onPick={(p) => setPicked((prev) => [...prev, p])} footer={<caption>{picked.join(",")}</caption>} />
      </div>
    );
  }
  const isLeaf = (type: unknown) => type === Leaf;

  it("reaches a leaf control rendered two components down, and its handler drives the mounted component", () => {
    const m = mountComponent(View, {});
    const deep = expandTree(m.render().tree, { isLeaf });
    const leaves = findAll(deep, byType(Leaf));
    expect(leaves).toHaveLength(2);
    (leaves[1].props.onPick as (v: string) => void)("x");
    expect(m.render().html).toContain("<caption>b=x</caption>");
  });

  it("keeps the child's type and data props; its children are what it rendered (state included)", () => {
    const deep = expandTree(mountComponent(View, {}).render().tree, { isLeaf });
    const table = findOne(deep, byType(Table));
    expect(table.props.rows).toEqual(["a", "b"]);
    expect(table.props.footer).toBeUndefined();
    expect(textOf(findAll(deep, byType(Row))[0])).toContain("row: a");
    expect(findAll(deep, byType("caption"))).toHaveLength(1);
  });

  it("names the component that cannot render on its own", () => {
    function Broken(): React.ReactNode {
      throw new Error("needs a provider");
    }
    expect(() => expandTree(<div><Broken /></div>, { isLeaf })).toThrow(/<Broken> failed to render on its own/);
  });
});
