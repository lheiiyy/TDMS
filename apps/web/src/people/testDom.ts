// Test support only (FS-39 PR 2): the smallest document React needs to run a component in Vitest's
// node environment, so a test can type, click and read the result without a DOM package (a new
// dependency needs Leo's OK). It models no layout and no event bubbling: a click calls the button's
// own React handler. Real browser behaviour is checked in e2e/people-actions.e2e.ts.
import type { ReactElement } from 'react';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

class FakeNode {
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  ownerDocument: FakeDocument | null = null;
  nodeValue: string | null = null;
  constructor(
    readonly nodeType: number,
    readonly nodeName: string,
  ) {}
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): FakeNode | null {
    return this.childNodes.at(-1) ?? null;
  }
  get nextSibling(): FakeNode | null {
    const all = this.parentNode?.childNodes ?? [];
    return all[all.indexOf(this) + 1] ?? null;
  }
  appendChild(node: FakeNode): FakeNode {
    return this.insertBefore(node, null);
  }
  insertBefore(node: FakeNode, before: FakeNode | null): FakeNode {
    node.parentNode?.removeChild(node);
    this.childNodes.splice(
      before === null ? this.childNodes.length : this.childNodes.indexOf(before),
      0,
      node,
    );
    node.parentNode = this;
    return node;
  }
  removeChild(node: FakeNode): FakeNode {
    this.childNodes = this.childNodes.filter((n) => n !== node);
    node.parentNode = null;
    return node;
  }
  contains(node: FakeNode | null): boolean {
    for (let n = node; n !== null; n = n.parentNode) if (n === this) return true;
    return false;
  }
  get textContent(): string {
    return this.nodeType === 3
      ? (this.nodeValue ?? '')
      : this.childNodes.map((n) => n.textContent).join('');
  }
  set textContent(text: string) {
    for (const n of this.childNodes) n.parentNode = null;
    this.childNodes = [];
    if (text !== '' && this.ownerDocument)
      this.appendChild(this.ownerDocument.createTextNode(text));
  }
  addEventListener(): void {
    // Handlers are called through the React props (see `propsOf`), so no event is dispatched.
  }
  removeEventListener(): void {
    // See addEventListener.
  }
}

class FakeElement extends FakeNode {
  readonly namespaceURI = HTML_NS;
  readonly style: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  value = '';
  defaultValue = '';
  readonly tagName: string;
  constructor(name: string) {
    super(1, name.toUpperCase());
    this.tagName = this.nodeName;
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name.toLowerCase(), value);
  }
  /** Read by React for a `<select>`. */
  get options(): FakeNode[] {
    return this.childNodes;
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name.toLowerCase()) ?? null;
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name.toLowerCase());
  }
  hasAttribute(name: string): boolean {
    return this.attributes.has(name.toLowerCase());
  }
  focus(): void {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }
  scrollIntoView(): void {
    // No layout here.
  }
}

class FakeDocument extends FakeNode {
  activeElement: FakeElement | null = null;
  defaultView: unknown = null;
  readonly documentElement: FakeElement;
  readonly body: FakeElement;
  constructor() {
    super(9, '#document');
    this.documentElement = this.createElement('html');
    this.body = this.createElement('body');
    this.appendChild(this.documentElement);
    this.documentElement.appendChild(this.body);
  }
  private own<T extends FakeNode>(node: T): T {
    node.ownerDocument = this;
    return node;
  }
  createElement(name: string): FakeElement {
    return this.own(new FakeElement(name));
  }
  createElementNS(_ns: string, name: string): FakeElement {
    return this.createElement(name);
  }
  createTextNode(text: string): FakeNode {
    const node = this.own(new FakeNode(3, '#text'));
    node.nodeValue = text;
    return node;
  }
}

type Handler = (event: unknown) => void;
interface Props {
  readonly onClick?: Handler;
  readonly onChange?: Handler;
  readonly onSubmit?: Handler;
}
function propsOf(node: FakeElement): Props {
  const key = Object.keys(node).find((k) => k.startsWith('__reactProps$'));
  if (key === undefined) throw new Error(`No React props on <${node.nodeName}>`);
  return (node as unknown as Record<string, Props>)[key] ?? {};
}

export interface Screen {
  /** All visible text. */
  text(): string;
  /** True when a button with this exact text is on the screen. */
  has(button: string): boolean;
  button(text: string): { readonly disabled: boolean };
  field(id: string): { readonly value: string; readonly readOnly: boolean };
  /** Clicks a button; a disabled one fails the test. */
  click(button: string): Promise<void>;
  type(fieldId: string, value: string): Promise<void>;
  /** Submits the form on the screen. */
  submit(): Promise<void>;
  /** Runs `step` (for example a late reply) and waits for the screen to settle. */
  run(step: () => void): Promise<void>;
  focusedId(): string | null;
  /** The text of every `role="alert"`. */
  alerts(): string[];
  unmount(): Promise<void>;
}

/** Renders `element` with React itself on a new small document. Call `unmount` at the end. */
export async function mount(element: ReactElement): Promise<Screen> {
  const document = new FakeDocument();
  const saved = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'].map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  const set = (name: string, value: unknown) =>
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  const window = {
    document,
    HTMLIFrameElement: class {},
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  document.defaultView = window;
  set('window', window);
  set('document', document);
  set('IS_REACT_ACT_ENVIRONMENT', true);
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container as unknown as Element);
  const run = async (step: () => void) => {
    await act(async () => {
      step();
      // Let every reply already resolved, and the reads it starts, reach the screen.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  const elements = (node: FakeNode = container): FakeElement[] =>
    node.childNodes.flatMap((n) => [...(n instanceof FakeElement ? [n] : []), ...elements(n)]);
  const buttons = (text: string) =>
    elements().filter((e) => e.nodeName === 'BUTTON' && e.textContent === text);
  const one = <T>(found: T | undefined, what: string): T => {
    if (found === undefined) throw new Error(`Not on the screen: ${what}`);
    return found;
  };
  const input = (id: string) =>
    one(
      elements().find((e) => e.getAttribute('id') === id),
      id,
    );
  const isDisabled = (e: FakeElement) => e.hasAttribute('disabled');
  await run(() => {
    root.render(element);
  });
  return {
    text: () => container.textContent,
    has: (text) => buttons(text).length > 0,
    button: (text) => ({ disabled: isDisabled(one(buttons(text)[0], text)) }),
    field: (id) => ({ value: input(id).value, readOnly: input(id).hasAttribute('readonly') }),
    click: async (text) => {
      const target = one(buttons(text)[0], text);
      if (isDisabled(target)) throw new Error(`Disabled: ${text}`);
      await run(() => {
        propsOf(target).onClick?.({ target });
      });
    },
    type: (id, value) =>
      run(() => {
        propsOf(input(id)).onChange?.({ target: { value } });
      }),
    submit: () => {
      const form = one(
        elements().find((e) => e.nodeName === 'FORM'),
        'a form',
      );
      return run(() => {
        propsOf(form).onSubmit?.({ preventDefault: () => undefined });
      });
    },
    run,
    focusedId: () => document.activeElement?.getAttribute('id') ?? null,
    alerts: () =>
      elements()
        .filter((e) => e.getAttribute('role') === 'alert')
        .map((e) => e.textContent),
    unmount: async () => {
      await run(() => {
        root.unmount();
      });
      for (const [name, descriptor] of saved) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    },
  };
}
