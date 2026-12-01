import { Plus, X } from 'lucide-react';
import { Controller, useFieldArray, useFormContext } from 'react-hook-form';
import { Button, Checkbox, Input, Label, Textarea } from '@librechat/client';
import type { MCPServerFormData } from '../hooks/useMCPServerForm';
import { useLocalize } from '~/hooks';

export function GeneralListing() {
  const localize = useLocalize();
  const {
    register,
    formState: { errors },
  } = useFormContext<MCPServerFormData>();
  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <Label htmlFor="mcp-overview">{localize('com_ui_hub_detailed_description')}</Label>
        <Textarea
          id="mcp-overview"
          rows={5}
          maxLength={12000}
          aria-invalid={Boolean(errors.overview)}
          aria-describedby="mcp-overview-help"
          {...register('overview')}
        />
        <p id="mcp-overview-help" className="text-text-secondary text-xs">
          {errors.overview?.message ?? localize('com_ui_hub_markdown_help')}
        </p>
      </div>
      <Entries name="useCases" />
      <Entries name="examples" />
    </div>
  );
}

function Entries({ name }: { name: 'useCases' | 'examples' }) {
  const localize = useLocalize();
  const { register, control } = useFormContext<MCPServerFormData>();
  const { fields, append, remove } = useFieldArray({ control, name });
  const label = localize(name === 'useCases' ? 'com_ui_hub_use_cases' : 'com_ui_hub_examples');
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{label}</legend>
      {fields.map((field, index) => (
        <div key={field.id} className="flex items-center gap-2">
          <Input
            aria-label={`${label} ${index + 1}`}
            maxLength={1000}
            {...register(`${name}.${index}.text`)}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`${localize('com_ui_remove')} · ${label} ${index + 1}`}
            onClick={() => remove(index)}
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
      ))}
      {fields.length < 12 && (
        <Button type="button" variant="ghost" onClick={() => append({ text: '' })}>
          <Plus className="size-4" aria-hidden="true" />
          {localize(name === 'useCases' ? 'com_ui_hub_add_use_case' : 'com_ui_hub_add_example')}
        </Button>
      )}
    </fieldset>
  );
}

export function ExternalAccess() {
  const localize = useLocalize();
  const { control } = useFormContext<MCPServerFormData>();
  return (
    <div className="border-border-light flex items-start gap-3 border-t pt-4">
      <Controller
        name="externalAccess"
        control={control}
        render={({ field }) => (
          <Checkbox
            id="mcp-external-access"
            ref={field.ref}
            checked={field.value}
            onCheckedChange={(checked) => field.onChange(checked === true)}
            onBlur={field.onBlur}
            aria-labelledby="mcp-external-access-label"
            aria-describedby="mcp-external-access-help"
          />
        )}
      />
      <div className="space-y-1">
        <Label id="mcp-external-access-label" htmlFor="mcp-external-access">
          {localize('com_ui_hub_external_access')}
        </Label>
        <p id="mcp-external-access-help" className="text-text-secondary text-xs">
          {localize('com_ui_hub_external_access_help')}
        </p>
      </div>
    </div>
  );
}
