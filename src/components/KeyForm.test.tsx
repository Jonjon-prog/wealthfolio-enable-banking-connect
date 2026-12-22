// @vitest-environment jsdom
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { msg, type Wording } from '../lib/message';
import { installTestI18n } from '../test-utils/i18n';
import { KeyForm } from './KeyForm';

beforeAll(() => installTestI18n());
afterEach(cleanup);

const FILE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const OTHER_ID = '11111111-1111-4111-8111-111111111111';
const BODY = 'MIIBVgIBADANBgkqhkiG9w0BAQEFAASCAUAwggE8';
const PEM = `-----BEGIN PRIVATE KEY-----\n${BODY}\n-----END PRIVATE KEY-----`;

const file = (name = `${FILE_ID}.pem`, text = PEM) => new File([text], name);
const chooser = () => screen.getByLabelText<HTMLInputElement>(/Drop the \.pem file here|Choose another file/);
const idField = () => screen.getByLabelText<HTMLInputElement>('Application ID');
const keyText = () => screen.getByLabelText<HTMLTextAreaElement>('Private key text');
const save = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Check and save' });
const way = (name: string) => screen.getByRole('button', { name });
const page = () => document.body.textContent + [...document.querySelectorAll('input')].map((i) => i.value).join();

function form(over: Partial<Parameters<typeof KeyForm>[0]> = {}) {
  const props = { busy: false, onSave: vi.fn(async (): Promise<Wording | undefined> => undefined), ...over };
  return { ...render(<KeyForm {...props} />), props };
}

/** A drop as the browser sends it, with its files; returns whether the browser was kept from opening them. */
async function drop(target: Element | Window, files: File[]) {
  const event = createEvent.drop(target as Element);
  Object.defineProperty(event, 'dataTransfer', { value: { files, types: ['Files'] } });
  await act(async () => void fireEvent(target, event));
  return event.defaultPrevented;
}

describe('KeyForm', () => {
  it('asks for the file first, and keeps the save off until it is given', () => {
    form();
    expect(chooser()).toHaveProperty('type', 'file');
    expect(save().disabled).toBe(true);
    expect(screen.getByText('Drop the .pem file first')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('keeps the save off while the file just chosen is read, so the one before is not sent', async () => {
    const user = userEvent.setup();
    const { props } = form();
    await user.upload(chooser(), file());
    expect(save().disabled).toBe(false);
    let finish = (_text: string) => {};
    const slow = file(`${OTHER_ID}.pem`);
    slow.slice = () => ({ text: () => new Promise<string>((resolve) => (finish = resolve)) }) as unknown as Blob;

    await user.upload(chooser(), slow);
    expect(save().disabled).toBe(true);
    await user.click(save());
    expect(props.onSave).not.toHaveBeenCalled();

    await act(async () => finish(PEM));
    expect(save().disabled).toBe(false);
  });

  it('fills the id from the name of the file and never shows what the file holds', async () => {
    const user = userEvent.setup();
    const { props } = form();

    await user.upload(chooser(), file());
    expect(idField().value).toBe(FILE_ID);
    expect(screen.getByText(`${FILE_ID}.pem`)).toBeTruthy();
    expect(page()).not.toContain(BODY);

    await user.click(way('Paste the text'));
    expect(keyText().value).toBe('');
    await user.click(way('.pem file'));

    await user.click(save());
    expect(props.onSave).toHaveBeenCalledWith({ appId: FILE_ID, privateKey: PEM });
  });

  it('takes a file dropped on it', async () => {
    form();
    expect(await drop(chooser().closest('label')!, [file()])).toBe(true);
    expect(idField().value).toBe(FILE_ID);
    expect(save().disabled).toBe(false);
  });

  it('ignores a file dropped beside it, which the browser would open in place of the page', async () => {
    form();
    expect(await drop(window, [file()])).toBe(true);
    expect(idField().value).toBe('');
    // Text dragged into a field is none of its business.
    const text = createEvent.drop(idField());
    Object.defineProperty(text, 'dataTransfer', { value: { files: [], types: ['text/plain'] } });
    fireEvent(idField(), text);
    expect(text.defaultPrevented).toBe(false);
  });

  it('keeps an id typed before the file, says they do not go together, and takes the one of the file on request', async () => {
    const user = userEvent.setup();
    form();
    await user.type(idField(), OTHER_ID);
    await user.upload(chooser(), file());

    expect(idField().value).toBe(OTHER_ID);
    expect(idField().getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toContain(`The chosen file is named ${FILE_ID}.pem`);
    expect(screen.getByText(`Typed: ${OTHER_ID} · expected from the file: ${FILE_ID}`)).toBeTruthy();

    await user.click(way('Use this ID'));
    expect(idField().value).toBe(FILE_ID);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('takes a key pasted as text with an id typed', async () => {
    const user = userEvent.setup();
    const { props } = form();
    await user.click(way('Paste the text'));
    expect(screen.getByText('Paste the key text first')).toBeTruthy();
    await user.click(keyText());
    await user.paste(PEM);
    expect(screen.getByText('Type the application ID')).toBeTruthy();
    await user.type(idField(), OTHER_ID);
    await user.click(save());
    expect(props.onSave).toHaveBeenCalledWith({ appId: OTHER_ID, privateKey: PEM });
  });

  it('says why a file is not a key, or an id not an id', async () => {
    const user = userEvent.setup();
    form();
    await user.upload(chooser(), file(`${FILE_ID}.pem`, 'hello'));
    expect(screen.getByText(/This is not a PEM private key/)).toBeTruthy();
    expect(save().disabled).toBe(true);
    await user.type(idField(), 'x');
    expect(screen.getByText(/does not look like an application ID/)).toBeTruthy();
  });

  it('says a file that cannot be read could not be', async () => {
    form();
    const broken = file();
    broken.slice = () => ({ text: () => Promise.reject(new Error('NotReadableError')) }) as unknown as Blob;
    await drop(chooser().closest('label')!, [broken]);
    expect(screen.getByText(/This file could not be read/)).toBeTruthy();
  });

  it('keeps the last file chosen when an earlier one is read after it', async () => {
    form();
    let release = (_text: string) => {};
    const slow = file(`${OTHER_ID}.pem`);
    slow.slice = () => ({ text: () => new Promise<string>((r) => (release = r)) }) as unknown as Blob;
    try {
      await drop(chooser().closest('label')!, [slow]);
      await drop(chooser().closest('label')!, [file()]);
      expect(idField().value).toBe(FILE_ID);
    } finally {
      await act(async () => release(PEM));
    }
    expect(idField().value).toBe(FILE_ID);
  });

  it('keeps what was given and says the problem, until something changes', async () => {
    const user = userEvent.setup();
    form({ onSave: vi.fn(async () => msg('settings.checkError.unknownApplication')) });
    await user.upload(chooser(), file());
    await user.click(save());
    expect(screen.getByRole('alert').textContent).toMatch(/does not know this application ID/);
    expect(idField().value).toBe(FILE_ID);
    await user.type(idField(), 'x');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('stays still while the key is checked', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const { rerender, props } = form({ onCancel });
    await user.upload(chooser(), file());
    rerender(<KeyForm {...props} busy />);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Checking…' }).disabled).toBe(true);
    expect(chooser().disabled).toBe(true);
    expect(idField().disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cancel' }).disabled).toBe(true);
    await drop(chooser().closest('label')!, [file(`${OTHER_ID}.pem`)]);
    expect(idField().value).toBe(FILE_ID);
  });
});
