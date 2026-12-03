import React, { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { GoogleLogin } from "@react-oauth/google";
import { toast } from "react-toastify";
import { LuEye, LuEyeOff, LuLoaderCircle } from "react-icons/lu";

import { validateEmail } from "./validate";
import { ReadHubImages } from "../../assets/asset";
import AuthLayout, { AuthButton, AuthField, AuthProviders } from "../../Components/AuthLayout";
import axiosConfig from "../../Util/axiosConfig";
import { authInputClass } from "../../Util/authStyles";
import { apiEndpoints } from "../../Util/apiEndpoints";
import { storeSession } from "../../Util/session";

const Signup = () => {
  const navigate = useNavigate();

  /*
    Which door they came through.

    Carried in the query rather than stored, so somebody who abandons the form
    and comes back is asked again rather than silently resuming a choice they
    have forgotten making. Anything unrecognised reads as a student, which is
    who most of ReadHub is.
  */
  const [params] = useSearchParams();
  const asked = params.get("as");
  const KINDS = ["student", "reader", "author"];
  const accountKind = KINDS.includes(asked) ? asked : "student";
  const asAuthor = accountKind === "author";

  /*
    Nobody reaches this form without having answered the question first.

    The fork lives at `/get-started` and every button now goes through it --
    but an old link, a bookmark or a typed URL still arrives here, and this
    page quietly treated that as "student". So somebody who meant to sign up
    as an author got a reader's account and no sign that a choice had been
    made for them, which is how the fork came to be deployed and invisible
    for weeks. Sent back to the question instead; `replace` so Back goes to
    where they actually came from rather than bouncing between the two.
  */
  useEffect(() => {
    if (!KINDS.includes(asked)) navigate("/get-started", { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);

  // Authors agree to terms about selling; readers have nothing extra to agree to.
  const [agreedToAuthorTerms, setAgreedToAuthorTerms] = useState(false);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();

    // basic validation
    if (!name.trim()) {
      setError("Please enter your full name");
      return;
    }
    if (!validateEmail(email)) {
      setError("Please enter your email address");
      return;
    }
    if (!password.trim()) {
      setError("Please enter your password");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    setError("");
    setLoading(true);

    try {
      const response = await axiosConfig.post(apiEndpoints.REGISTER, {
        username: name,
        email,
        password,
        accountKind,
      });
      if (response.status === 201 || response.status === 200) {
        toast.success("Profile created successfully.");
        /*
          Authors land on sign-in with their destination attached, because
          registering does not sign anybody in. Without it they arrive at the
          home screen with no idea where author setup lives -- which is
          exactly the state that made the whole of Phase 2 unreachable.
        */
        navigate(asAuthor ? "/login?next=/author/setup" : "/login");
      }
    } catch (err) {
      setError(
        err.response?.data?.message || "An error occurred during registration."
      );
    } finally {
      setLoading(false);
    }
  };



  const handleGoogleSuccess = async (credentialResponse) => {
    const idToken = credentialResponse.credential;
    setLoading(true);
    try {
      const response = await axiosConfig.post(apiEndpoints.GOOGLE_AUTH, {
        idToken,
      });
      if (response.status === 200) {
        toast.success("Logged in successfully.");
        storeSession(response.data);
        navigate("/home");
      }
    } catch (err) {
      setError(
        err.response?.data?.message || "An error occurred during Google login."
      );
      toast.error(
        err.response?.data?.message || "An error occurred during Google login."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleError = () => {
    setError("Google login failed. Please try again.");
    toast.error("Google login failed. Please try again.");
  };

  return (
    <AuthLayout
      title={asAuthor ? "Create your author account" : "Create an account"}
      subtitle={
        asAuthor
          ? "Sell your books and talk to readers on ReadHub"
          : "Sign up to start reading today"
      }
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <AuthField label="Username">
          <input
            type="text"
            id="username"
            autoComplete="username"
            placeholder="Your name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={authInputClass(false)}
          />
        </AuthField>

        <AuthField label="Email">
          <input
            type="email"
            id="email"
            autoComplete="email"
            placeholder="example@gmail.com"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={authInputClass(false)}
          />
        </AuthField>

        <AuthField label="Password" hint="At least 8 characters">
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              id="password"
              autoComplete="new-password"
              placeholder="********"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={`${authInputClass(false)} pr-12`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((shown) => !shown)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-faint transition-colors hover:text-ink"
            >
              {showPassword ? <LuEyeOff size={18} /> : <LuEye size={18} />}
            </button>
          </div>
        </AuthField>

        {/* The mismatch is shown on this field rather than the first: it is the
            one to correct, and the reader is looking at it. */}
        <AuthField
          label="Confirm Password"
          error={confirmPassword && password !== confirmPassword ? "Passwords do not match" : ""}
        >
          <div className="relative">
            <input
              type={showConfirmPassword ? "text" : "password"}
              id="confirmPassword"
              autoComplete="new-password"
              placeholder="********"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className={`${authInputClass(Boolean(confirmPassword) && password !== confirmPassword)} pr-12`}
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword((shown) => !shown)}
              aria-label={showConfirmPassword ? "Hide password" : "Show password"}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-faint transition-colors hover:text-ink"
            >
              {showConfirmPassword ? <LuEyeOff size={18} /> : <LuEye size={18} />}
            </button>
          </div>
        </AuthField>

        {/*
          Authors agree to terms about selling. Required, because it is the
          agreement that lets somebody take money through us -- and because
          ticking it is the moment they read it.
        */}
        {asAuthor && (
          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              checked={agreedToAuthorTerms}
              onChange={(event) => setAgreedToAuthorTerms(event.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand-500)]"
            />
            <span className="text-label_Medium text-ink-soft">
              I agree to the{" "}
              <a href="/terms" target="_blank" rel="noreferrer" className="text-brand underline">
                Author Terms
              </a>{" "}
              and{" "}
              <a href="/privacy" target="_blank" rel="noreferrer" className="text-brand underline">
                Privacy Policy
              </a>
              .
            </span>
          </label>
        )}

        {error && (
          <p role="alert" className="text-label_Medium text-danger">
            {error}
          </p>
        )}

        <AuthButton loading={loading} disabled={asAuthor && !agreedToAuthorTerms}>
          {loading ? (
            <span className="flex items-center justify-center gap-2">
              <LuLoaderCircle className="h-4 w-4 animate-spin" />
              Creating account...
            </span>
          ) : (
            "Create Account"
          )}
        </AuthButton>

        <AuthProviders>
          {/* The SDK draws this button inside an iframe, so its corners cannot
              be styled from here -- `shape="pill"` is how it is asked for, and
              it matches the rounded actions on the rest of the page. */}
          <GoogleLogin
            onSuccess={handleGoogleSuccess}
            onError={handleGoogleError}
            shape="pill"
            size="large"
            text="signup_with"
            width="280"
            logo_alignment="center"
          />
        </AuthProviders>

        <p className="text-center text-body_Medium text-ink-soft">
          Already have an account?{" "}
          <button
            type="button"
            onClick={() => navigate("/login")}
            className="font-bold text-brand hover:underline"
          >
            Sign in
          </button>
        </p>
      </form>
    </AuthLayout>
  );
};

export default Signup;
