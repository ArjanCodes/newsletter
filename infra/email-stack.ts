import { RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import { EmailIdentity, Identity } from "aws-cdk-lib/aws-ses";
import type { Construct } from "constructs";

interface EmailStackProps extends StackProps {
  /** The domain the emails come from. */
  domain: string;
}

/**
 * The domain SES sends from. Deployed once, not per stage: an account has
 * one identity for a domain, and both stages send with it.
 */
export class EmailStack extends Stack {
  constructor(scope: Construct, id: string, props: EmailStackProps) {
    super(scope, id, props);

    // Signed with DKIM (Easy DKIM, 2048-bit: the defaults). SES gives the DNS
    // records that prove the domain is ours; they are added to the DNS by hand.
    const identity = new EmailIdentity(this, "Domain", {
      identity: Identity.domain(props.domain),
      // Bounces come back to a subdomain of our own. SPF then passes in our
      // domain's name too, next to DKIM, and the domain's own SPF record
      // stays as it is.
      mailFromDomain: `mail.${props.domain}`,
    });
    // Kept when it leaves the stack. A new identity gets new DKIM keys: the
    // DNS records would have to be made again, and nothing can be sent until
    // they are.
    identity.applyRemovalPolicy(RemovalPolicy.RETAIN);
  }
}
