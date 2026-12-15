/**
 * 轻量下拉：原生 <select> 在 webview 里点开有可感知延迟（macOS 上尤甚），
 * 这里用「按钮 + 绝对定位列表」自绘，交互与稿纸工具栏的下拉一致。
 */
export interface DropdownOption {
  value: string;
  label: string;
}

/** 「结尾」下拉的选项：论坛模式补什么收尾语（面板与侧边栏共用） */
export const ENDING_OPTIONS: DropdownOption[] = [
  { value: 'none', label: '无' },
  { value: 'pending', label: '待续' },
  { value: 'complete', label: '完结' },
];

/** 「对齐」下拉的选项：论坛模式手动指定原稿某行的对齐方式 */
export const ALIGN_OPTIONS: DropdownOption[] = [
  { value: 'auto', label: '自动' },
  { value: 'left', label: '靠左' },
  { value: 'center', label: '居中' },
  { value: 'right', label: '靠右' },
];

export interface DropdownHandle {
  setValue(value: string): void;
  readonly value: string;
}

export function mountDropdown(
  root: HTMLElement,
  options: DropdownOption[],
  initial: string,
  onChange: (value: string) => void
): DropdownHandle {
  let current = initial;

  root.classList.add('ts-drop');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ts-drop-btn';

  const list = document.createElement('div');
  list.className = 'ts-drop-list';
  list.setAttribute('role', 'listbox');

  const labelOf = (value: string) =>
    options.find((option) => option.value === value)?.label ?? '';

  const renderButton = () => {
    button.textContent = labelOf(current);
  };

  const renderList = () => {
    list.replaceChildren(
      ...options.map((option) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'ts-drop-item';
        item.textContent = option.label;
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(option.value === current));
        item.classList.toggle('is-selected', option.value === current);
        item.addEventListener('click', (event) => {
          event.stopPropagation();
          const changed = option.value !== current;
          current = option.value;
          renderButton();
          renderList();
          close();
          if (changed) onChange(current);
        });
        return item;
      })
    );
  };

  const open = () => root.classList.add('is-open');
  const close = () => root.classList.remove('is-open');

  button.addEventListener('click', (event) => {
    event.stopPropagation();
    if (root.classList.contains('is-open')) close();
    else open();
  });

  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      close();
      button.focus();
    }
  });

  document.addEventListener('click', (event) => {
    if (!root.contains(event.target as Node)) close();
  });

  root.append(button, list);
  renderButton();
  renderList();

  return {
    setValue(value: string) {
      if (value === current) return;
      current = value;
      renderButton();
      renderList();
    },
    get value() {
      return current;
    },
  };
}
