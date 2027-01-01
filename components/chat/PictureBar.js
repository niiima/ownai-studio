import ModelPicker from "./ModelPicker";

// Above "/image …" in the message box: which image model gets it.
export default function PictureBar({ isEdit, models, value, onPick }) {
  const [only] = models;

  return (
    <div className="flex w-full min-w-0 flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
      <span>{isEdit ? "Changes this picture with" : "Makes a picture with"}</span>

      {models.length > 1 ? (
        <ModelPicker
          engines={models}
          value={value}
          onPick={onPick}
          label="Image model"
        />
      ) : (
        <span dir="auto" className="text-foreground">
          {only.name}
        </span>
      )}

      {!isEdit && (
        <span className="ml-auto">Add 16:9, 4:3 or 9:16 for another shape</span>
      )}
    </div>
  );
}
