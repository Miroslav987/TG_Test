import { Trash2 } from "lucide-react";
import ActionForm, { SubmitButton, type FormAction } from "./ActionForm";
import DialogButton from "./Dialog";

/** Удаление с подтверждением: что исчезнет, видно до нажатия. */
export default function ConfirmButton({ action, fields, label = "Удалить", title, text, success, className = "btn btn-small btn-danger-quiet" }: {
  action: FormAction;
  /** Скрытые поля формы. */
  fields: Record<string, string>;
  label?: string;
  title: string;
  text: string;
  success: string;
  className?: string;
}) {
  return (
    <DialogButton label={label} icon={<Trash2 />} className={className} title={title} description={text}>
      <ActionForm action={action} success={success}>
        {Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <SubmitButton className="btn btn-danger" icon={<Trash2 />}>{label}</SubmitButton>
      </ActionForm>
    </DialogButton>
  );
}
