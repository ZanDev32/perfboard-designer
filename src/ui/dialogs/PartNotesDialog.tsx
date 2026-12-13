import {useEffect, useRef, useState} from "react";
import {partNotes, setPartNotes} from "../../features/part-notes";
import type {Part} from "../../interfaces/placed-part.interface";
import {MAX_PART_NOTE_LENGTH} from "../../project-file/part-notes";
import {Modal} from "../components/Modal";

// A placed part's own note to whoever builds the board: the caveat the board can't show ("Lift D5
// and remove the R17 jumper before the devkit goes into J8"), shown with the part in build mode.

export function PartNotesDialog({part, onClose}: {part: Part; onClose: () => void}) {
  const [text, setText] = useState(() => partNotes(part));
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => box.current?.focus(), []);

  const save = () => {
    onClose();
    setPartNotes(part, text);
  };

  return (
    <Modal title={`${part.ref} Notes`} className="custom-part-card" onClose={onClose} onSubmit={save}>
      <div className="modal-body">
        <p className="share-note">
          What whoever builds this board must know about {part.ref} that the board can&apos;t show: a
          jumper to remove, a part to lift, a port to block. Build mode shows it with the part.
        </p>
        <textarea ref={box} rows={4} maxLength={MAX_PART_NOTE_LENGTH} value={text}
          onChange={e => setText(e.target.value)} aria-label={`${part.ref} note`}/>
      </div>

      <div className="modal-footer">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn-primary">Save Note</button>
      </div>
    </Modal>
  );
}
