import { createClient } from "npm:@supabase/supabase-js@2";

const BOOKS: Record<string, { title: string; price: number }> = {
  "book-one": { title: "Is it red yet?", price: 799 },
  "book-two": { title: "Oh! Where am I?", price: 799 },
};
const GIFT_WRAP_PRICE = 25;
const TURNSTILE_HOSTNAMES = new Set([
  "natureninja.in",
  "www.natureninja.in",
  "prabhakarux-eng.github.io",
]);
const ALLOWED_ORIGINS = new Set([
  "https://natureninja.in",
  "https://www.natureninja.in",
  "https://prabhakarux-eng.github.io",
]);

function response(body: unknown, status = 200, origin = "") {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  });
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }
  return new Response(JSON.stringify(body), { status, headers });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";

  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return response({ ok: false, error: "This website origin is not allowed." }, 403);
  }
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Origin": origin,
        "Vary": "Origin",
      },
    });
  }
  if (req.method !== "POST") {
    return response({ ok: false, error: "Method not allowed." }, 405, origin);
  }

  try {
    const body = await req.json();

    // Verify the one-time Turnstile token on the server before accepting an order.
    const turnstileSecret = Deno.env.get("TURNSTILE_SECRET_KEY");
    const turnstileToken = typeof body.turnstile_token === "string" ? body.turnstile_token : "";
    if (!turnstileSecret) {
      console.error("Missing TURNSTILE_SECRET_KEY server environment variable.");
      return response({ ok: false, error: "Security check is not configured. Please contact Nature Ninja." }, 500, origin);
    }
    if (!turnstileToken) {
      return response({ ok: false, error: "Please complete the security check and try again." }, 400, origin);
    }

    const verificationForm = new FormData();
    verificationForm.append("secret", turnstileSecret);
    verificationForm.append("response", turnstileToken);
    const clientIp = req.headers.get("cf-connecting-ip");
    if (clientIp) verificationForm.append("remoteip", clientIp);

    const verificationResponse = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      { method: "POST", body: verificationForm, signal: AbortSignal.timeout(10000) },
    );
    if (!verificationResponse.ok) {
      console.error("Cloudflare Turnstile verification endpoint returned:", verificationResponse.status);
      return response({ ok: false, error: "Security check could not be verified. Please try again." }, 502, origin);
    }

    const verification = await verificationResponse.json();
    if (
      verification.success !== true ||
      verification.action !== "checkout" ||
      !TURNSTILE_HOSTNAMES.has(verification.hostname)
    ) {
      console.warn("Turnstile verification rejected:", {
        success: verification.success,
        action: verification.action,
        hostname: verification.hostname,
        errorCodes: verification["error-codes"],
      });
      return response({ ok: false, error: "Security check failed or expired. Please complete it again." }, 400, origin);
    }

    const requiredStrings = [
      "order_reference", "full_name", "phone", "address_line1", "city", "state", "pincode",
    ];
    for (const key of requiredStrings) {
      if (typeof body[key] !== "string" || !body[key].trim()) {
        return response({ ok: false, error: `Please provide ${key.replaceAll("_", " ")}.` }, 400, origin);
      }
    }

    const orderReference = body.order_reference.trim();
    if (!/^NN-\d{8}-[A-F0-9]{8}$/.test(orderReference)) {
      return response({ ok: false, error: "Invalid order reference. Please try again." }, 400, origin);
    }
    const phone = body.phone.replace(/\D/g, "");
    const pincode = body.pincode.trim();
    if (!/^[6-9]\d{9}$/.test(phone)) return response({ ok: false, error: "Enter a valid 10-digit Indian mobile number." }, 400, origin);
    if (!/^[1-9]\d{5}$/.test(pincode)) return response({ ok: false, error: "Enter a valid 6-digit PIN code." }, 400, origin);
    if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 10) {
      return response({ ok: false, error: "Your cart is empty or contains invalid items." }, 400, origin);
    }

    // Rebuild product names, prices and totals on the server. Never trust browser totals.
    const cleanItems: Array<{
      book_id: string; title: string; qty: number; unit_price: number; line_total: number;
    }> = [];
    let subtotal = 0;
    for (const item of body.items) {
      const book = BOOKS[item?.book_id];
      const qty = Number(item?.qty);
      if (!book || !Number.isInteger(qty) || qty < 1 || qty > 20) {
        return response({ ok: false, error: "One or more cart items are invalid." }, 400, origin);
      }
      const lineTotal = book.price * qty;
      subtotal += lineTotal;
      cleanItems.push({
        book_id: item.book_id,
        title: book.title,
        qty,
        unit_price: book.price,
        line_total: lineTotal,
      });
    }

    const giftWrap = body.gift_wrap === true;
    const giftWrapCharge = giftWrap ? GIFT_WRAP_PRICE : 0;
    const total = subtotal + giftWrapCharge;

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      console.error("Missing Supabase server environment variables.");
      return response({ ok: false, error: "Order service is not configured. Please contact Nature Ninja." }, 500, origin);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Idempotency: a network retry for the same reference returns the existing order.
    const { data: existing, error: lookupError } = await admin
      .from("orders")
      .select("id, order_reference")
      .eq("order_reference", orderReference)
      .maybeSingle();

    if (lookupError) {
      console.error("Order idempotency lookup failed:", lookupError);
      return response({ ok: false, error: "We could not verify your order. Please try again." }, 500, origin);
    }
    if (existing) {
      return response({ ok: true, id: existing.id, order_reference: existing.order_reference }, 200, origin);
    }

    const { data, error } = await admin
      .from("orders")
      .insert({
        order_reference: orderReference,
        full_name: body.full_name.trim().slice(0, 120),
        phone,
        email: typeof body.email === "string" && body.email.trim() ? body.email.trim().slice(0, 254) : null,
        address_line1: body.address_line1.trim().slice(0, 250),
        address_line2: typeof body.address_line2 === "string" ? body.address_line2.trim().slice(0, 250) || null : null,
        landmark: typeof body.landmark === "string" ? body.landmark.trim().slice(0, 150) || null : null,
        city: body.city.trim().slice(0, 100),
        state: body.state.trim().slice(0, 100),
        pincode,
        items: cleanItems,
        subtotal,
        gift_wrap: giftWrap,
        gift_wrap_charge: giftWrapCharge,
        total,
        status: "New",
      })
      .select("id, order_reference")
      .single();

    if (error) {
      console.error("Order insert failed:", error);
      if (error.code === "23505") {
        // A concurrent retry may have inserted the same reference after the lookup.
        const { data: duplicate } = await admin
          .from("orders")
          .select("id, order_reference")
          .eq("order_reference", orderReference)
          .maybeSingle();
        if (duplicate) {
          return response({ ok: true, id: duplicate.id, order_reference: duplicate.order_reference }, 200, origin);
        }
        return response({ ok: false, error: "This order was already submitted. Please contact us if you need help." }, 409, origin);
      }
      return response({ ok: false, error: "We could not save your order. Please try again." }, 500, origin);
    }

    return response({ ok: true, id: data.id, order_reference: data.order_reference }, 200, origin);
  } catch (error) {
    console.error("Unexpected create-order error:", error);
    const message = error instanceof DOMException && error.name === "TimeoutError"
      ? "The security verification timed out. Please complete the security check and try again."
      : "Something went wrong while saving your order.";
    return response({ ok: false, error: message }, 500, origin);
  }
});
