/**
 * The page already asks whether the flash is erased (INS-13), so the "Erase device" step of ESP Web Tools is
 * skipped. The manifest cannot say "never erase": without its question ESP Web Tools always erases. Our
 * manifest therefore still requests the question (only when erasing is switched off), and the dialog answers
 * it with "no" before it is shown. This uses internals of the dialog (tested with the real one in the E2E
 * tests); should they change, the question simply appears again and nothing is erased unasked.
 */
interface InstallDialog {
  _state?: string;
  _startInstall?: (erase: boolean) => void;
  willUpdate(changed: unknown): void;
}

let done = false;

export function skipEraseQuestion(): void {
  if (done) return;
  done = true;
  // ESP Web Tools loads its dialog on the first click
  void customElements.whenDefined('ewt-install-dialog').then((ctor) => {
    const proto = ctor.prototype as InstallDialog;
    const willUpdate = proto.willUpdate;
    proto.willUpdate = function (this: InstallDialog, changed) {
      if (this._state === 'ASK_ERASE') this._startInstall?.(false);
      willUpdate?.call(this, changed);
    };
  });
}
