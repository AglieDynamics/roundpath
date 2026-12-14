import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { Facts, LegalDocument, type LegalSection } from "@/components/site/LegalDocument";
import { LEGAL_ENTITY } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Imprint",
  description: "The company behind RoundPath, how to reach it and where it is registered.",
};

const entity = LEGAL_ENTITY;

const SECTIONS: readonly LegalSection[] = [
  {
    id: "company",
    title: "Company",
    body: (
      <Facts
        items={[
          { label: "Name", value: entity.name },
          {
            label: "Address",
            value: entity.address.map((line, i) => (
              <Fragment key={line}>
                {i > 0 ? <br /> : null}
                {line}
              </Fragment>
            )),
          },
          { label: "Represented by", value: entity.representedBy },
          ...(entity.register ? [{ label: "Register", value: entity.register }] : []),
          ...(entity.vatId ? [{ label: "VAT ID", value: entity.vatId }] : []),
        ]}
      />
    ),
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <Facts
        items={[
          { label: "Email", value: <a href={`mailto:${entity.email}`}>{entity.email}</a> },
          ...(entity.phone ? [{ label: "Phone", value: entity.phone }] : []),
          { label: "Privacy", value: <a href={`mailto:${entity.privacyEmail}`}>{entity.privacyEmail}</a> },
        ]}
      />
    ),
  },
  {
    id: "responsible",
    title: "Responsible for the content",
    body: (
      <p>
        {entity.representedBy}, {entity.address.join(", ")}.
      </p>
    ),
  },
  {
    id: "notice",
    title: "Not investment advice",
    body: (
      <>
        <p>
          RoundPath is a software provider. It does not form funds, hold client money, arrange deals or advise on
          investments. Every evaluation report is an opinion on the material provided, not investment advice or a valuation
          for accounting or tax.
        </p>
        <p>
          RoundPath serves businesses and does not take part in consumer dispute resolution. The{" "}
          <Link href="/terms">terms</Link> and the <Link href="/privacy">privacy policy</Link> set out the rest.
        </p>
      </>
    ),
  },
];

export default function ImprintPage() {
  return (
    <LegalDocument title="Imprint" intro="Who runs RoundPath and how to reach us." current="/imprint" sections={SECTIONS} />
  );
}
