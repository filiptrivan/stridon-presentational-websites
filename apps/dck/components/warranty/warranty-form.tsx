"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { format, startOfDay, subDays } from "date-fns";
import { srLatn } from "date-fns/locale/sr-Latn";
import { CalendarIcon, Info, Loader2, Send, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";

import { submitWarrantyRegistration } from "@/app/produzetak-garancije/actions";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ProductAutocomplete } from "@/components/warranty/product-autocomplete";
import {
  ACCEPTED_FILE_TYPES,
  FILE_TOO_LARGE_ERROR,
  FILE_TYPE_ERROR,
  MAX_FILE_SIZE,
  RECEIPT_REQUIRED_ERROR,
  WARRANTY_WINDOW_DAYS,
  warrantySchema,
  type WarrantyFormData,
} from "@/lib/schemas/warranty";
import { useAutofillSync } from "@brand/shared/lib/hooks/useAutofillSync";
import { Button } from "@brand/ui/button";
import { Input } from "@brand/ui/input";
import { Label } from "@brand/ui/label";

const WarrantyForm = () => {
  const {
    register,
    handleSubmit,
    reset,
    control,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<WarrantyFormData>({
    resolver: zodResolver(warrantySchema),
    mode: "onTouched",
    defaultValues: {
      firstName: "",
      lastName: "",
      email: "",
      phoneNumber: "",
      product: undefined,
      serialNumber: "",
      purchaseDate: "",
      companyPib: "",
    },
  });

  const formRef = useAutofillSync(getValues, setValue);

  const [fileError, setFileError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // The form id lets PACMS save one registration for each filled form, so a double tap or a
  // retry makes no second one. It is made at the first submit, not in render: a value made in
  // render differs between the server and the browser. A failed submit keeps it; a successful
  // one clears it, so the next registration gets a new id.
  const formIdRef = useRef<string | null>(null);

  const [bounds, setBounds] = useState<{
    today: Date;
    earliest: Date;
  } | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setFileError(null);
    if (!file) {
      setFileName(null);
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setFileError(FILE_TOO_LARGE_ERROR);
      e.target.value = "";
      setFileName(null);
      return;
    }
    if (!ACCEPTED_FILE_TYPES.includes(file.type)) {
      setFileError(FILE_TYPE_ERROR);
      e.target.value = "";
      setFileName(null);
      return;
    }
    setFileName(file.name);
  };

  const onSubmit = async (data: WarrantyFormData) => {
    const file = fileInputRef.current?.files?.[0];
    if (!file) {
      setFileError(RECEIPT_REQUIRED_ERROR);
      return;
    }

    formIdRef.current ??= crypto.randomUUID();

    const formData = new FormData();
    formData.append("formId", formIdRef.current);
    formData.append("firstName", data.firstName);
    formData.append("lastName", data.lastName);
    formData.append("email", data.email);
    formData.append("phoneNumber", data.phoneNumber);
    formData.append("productSlug", data.product.slug);
    formData.append("serialNumber", data.serialNumber);
    formData.append("purchaseDate", data.purchaseDate);
    if (data.companyPib) {
      formData.append("companyPib", data.companyPib);
    }
    formData.append("receiptImage", file);

    const result = await submitWarrantyRegistration(formData);

    if (result.success) {
      toast.success(
        "Garancija je uspešno produžena! Potvrda je poslata na e-mail.",
      );
      reset();
      formIdRef.current = null;
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setFileName(null);
    } else {
      toast.error(result.error);
    }
  };

  return (
    <form
      ref={formRef}
      onSubmit={(e) => handleSubmit(onSubmit)(e)}
      className="max-w-3xl mx-auto w-full space-y-6"
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        <div className="space-y-2">
          <Label htmlFor="firstName">Ime</Label>
          <Input
            id="firstName"
            placeholder="Petar"
            autoComplete="given-name"
            className="bg-background border-border/50"
            aria-invalid={!!errors.firstName}
            {...register("firstName")}
          />
          {errors.firstName && (
            <p className="text-sm text-destructive">
              {errors.firstName.message}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="lastName">Prezime</Label>
          <Input
            id="lastName"
            placeholder="Petrović"
            autoComplete="family-name"
            className="bg-background border-border/50"
            aria-invalid={!!errors.lastName}
            {...register("lastName")}
          />
          {errors.lastName && (
            <p className="text-sm text-destructive">
              {errors.lastName.message}
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        <div className="space-y-2">
          <Label htmlFor="email">E-mail</Label>
          <Input
            id="email"
            type="email"
            placeholder="petar@primer.rs"
            autoComplete="email"
            className="bg-background border-border/50"
            aria-invalid={!!errors.email}
            {...register("email")}
          />
          {errors.email && (
            <p className="text-sm text-destructive">{errors.email.message}</p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="phoneNumber">Broj telefona</Label>
          <Input
            id="phoneNumber"
            type="tel"
            placeholder="065 123 4567"
            autoComplete="tel"
            className="bg-background border-border/50"
            aria-invalid={!!errors.phoneNumber}
            {...register("phoneNumber")}
          />
          {errors.phoneNumber && (
            <p className="text-sm text-destructive">
              {errors.phoneNumber.message}
            </p>
          )}
        </div>
      </div>

      <ProductAutocomplete control={control} />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        <div className="space-y-2">
          <Label htmlFor="serialNumber">Serijski broj alata</Label>
          <Input
            id="serialNumber"
            placeholder="Nalazi se na nalepnici alata"
            className="bg-background border-border/50"
            aria-invalid={!!errors.serialNumber}
            {...register("serialNumber")}
          />
          {errors.serialNumber && (
            <p className="text-sm text-destructive">
              {errors.serialNumber.message}
            </p>
          )}
        </div>

        <Controller
          name="purchaseDate"
          control={control}
          render={({ field }) => {
            const selectedDate = field.value
              ? new Date(field.value + "T00:00:00")
              : undefined;
            return (
              <div className="space-y-2">
                <Label id="purchaseDate-label">Datum kupovine</Label>
                <Popover
                  // Lazy on open: `new Date()` in the render path would bake the
                  // build date into the prerendered HTML and mismatch on hydration.
                  onOpenChange={(open) => {
                    if (!open || bounds) return;
                    const today = startOfDay(new Date());
                    setBounds({
                      today,
                      earliest: subDays(today, WARRANTY_WINDOW_DAYS),
                    });
                  }}
                >
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      data-empty={!field.value}
                      className="w-full justify-start text-left font-normal bg-background border-border/50 data-[empty=true]:text-muted-foreground"
                      aria-invalid={!!errors.purchaseDate}
                      aria-labelledby="purchaseDate-label"
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {selectedDate
                        ? format(selectedDate, "PPP", { locale: srLatn })
                        : "Izaberi datum"}
                    </Button>
                  </PopoverTrigger>
                  {bounds && (
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={selectedDate}
                        onSelect={(date) =>
                          field.onChange(date ? format(date, "yyyy-MM-dd") : "")
                        }
                        disabled={(date) =>
                          date > bounds.today || date < bounds.earliest
                        }
                        startMonth={bounds.earliest}
                        endMonth={bounds.today}
                        defaultMonth={selectedDate ?? bounds.today}
                        locale={srLatn}
                      />
                    </PopoverContent>
                  )}
                </Popover>
                {errors.purchaseDate && (
                  <p className="text-sm text-destructive">
                    {errors.purchaseDate.message}
                  </p>
                )}
              </div>
            );
          }}
        />
      </div>

      <div className="space-y-2">
        <Label id="receiptImage-label">Fotografija računa</Label>
        <div
          id="receiptImage-hint"
          className="flex gap-2 rounded-md border border-border/50 bg-muted/40 p-3 text-sm text-muted-foreground"
        >
          <Info className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Slika mora biti jasna i čitljiva, ako podaci sa računa nisu
            vidljivi, servis neće moći da prihvati garanciju.
          </span>
        </div>
        <input
          type="file"
          accept=".jpg,.jpeg,.png,.webp,.pdf"
          ref={fileInputRef}
          onChange={handleFileChange}
          className="sr-only"
          aria-labelledby="receiptImage-label"
          aria-describedby="receiptImage-hint"
          tabIndex={-1}
        />
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            className="bg-background border-border/50"
            onClick={() => fileInputRef.current?.click()}
            aria-invalid={!!fileError}
            aria-labelledby="receiptImage-label"
            aria-describedby="receiptImage-hint"
          >
            <Upload className="mr-2 h-4 w-4" />
            Izaberi fajl
          </Button>
          {fileName && (
            <span className="text-sm text-muted-foreground truncate">
              {fileName}
            </span>
          )}
        </div>
        {fileError && <p className="text-sm text-destructive">{fileError}</p>}
      </div>

      <div className="space-y-2">
        <Label htmlFor="companyPib">PIB firme (opciono)</Label>
        <Input
          id="companyPib"
          placeholder="123456789"
          inputMode="numeric"
          maxLength={9}
          className="bg-background border-border/50"
          aria-invalid={!!errors.companyPib}
          {...register("companyPib")}
        />
        {errors.companyPib && (
          <p className="text-sm text-destructive">
            {errors.companyPib.message}
          </p>
        )}
      </div>

      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Šalje se...
          </>
        ) : (
          <>
            <Send className="mr-2 h-4 w-4" />
            Produži garanciju
          </>
        )}
      </Button>
    </form>
  );
};

export default WarrantyForm;
