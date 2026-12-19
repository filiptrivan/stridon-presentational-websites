import { getBrandConfig } from "@brand/config";
import ContactHero, {
  type ContactHeroLabels,
} from "@brand/shared/components/contact/contact-hero";
import type {
  ContactFormLabels,
  ContactSendErrors,
} from "@brand/shared/components/contact/contact-form";
import { createPageMetadata } from "@brand/shared/lib/metadata";
import type { ContactErrorMessages } from "@brand/shared/lib/schemas/contact";

const brand = getBrandConfig();

export const metadata = createPageMetadata({
  title: "Kontakt",
  description: brand.contactDescription,
  canonicalUrl: "/kontakt",
});

type ContactPageProps = {
  email: string;
  labels?: ContactHeroLabels;
  formLabels?: ContactFormLabels;
  formErrors?: ContactErrorMessages;
  sendErrors?: ContactSendErrors;
};

const ContactPage = ({
  email,
  labels,
  formLabels,
  formErrors,
  sendErrors,
}: ContactPageProps) => {
  return (
    <div>
      <ContactHero
        email={email}
        labels={labels}
        formLabels={formLabels}
        formErrors={formErrors}
        sendErrors={sendErrors}
      />
    </div>
  );
};

export default ContactPage;
