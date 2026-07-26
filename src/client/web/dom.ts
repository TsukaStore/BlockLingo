export interface ClonedTemplateRoot<T extends Element> {
  fragment: DocumentFragment;
  root: T;
}

export function requiredElement<T extends Element>(
  root: ParentNode,
  selector: string,
): T {
  const element = root.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Missing required element: ${selector}`);
  }
  return element;
}

export function requiredElementById<T extends HTMLElement>(
  id: string,
  root: Document = document,
): T {
  const element = root.getElementById(id);
  if (!element) {
    throw new Error(`Missing required element: #${id}`);
  }
  return element as T;
}

export function cloneTemplateRoot<T extends Element>(
  template: HTMLTemplateElement,
  selector: string,
): ClonedTemplateRoot<T> {
  const fragment = template.content.cloneNode(true) as DocumentFragment;
  return {
    fragment,
    root: requiredElement<T>(fragment, selector),
  };
}

export function setButtonLoading(
  button: HTMLButtonElement,
  loading: boolean,
): void {
  button.dataset.loading = String(loading);
  button.disabled = loading;
  button.setAttribute("aria-busy", String(loading));
}

export function setFieldError(
  input: HTMLElement,
  errorElement: HTMLElement,
  message: string,
): void {
  input.setAttribute("aria-invalid", "true");
  errorElement.textContent = message;
  errorElement.hidden = false;
}

export function clearFieldError(
  input: HTMLElement,
  errorElement: HTMLElement,
): void {
  input.removeAttribute("aria-invalid");
  errorElement.textContent = "";
  errorElement.hidden = true;
}
