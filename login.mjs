import { supabase } from "./supabase-client.mjs";

const loginForm = document.querySelector("#login-form");
const loginNotice = document.querySelector("#login-notice");

function describeError(error) {
  return error instanceof Error ? error.message : "An unexpected error occurred.";
}

function showLoginNotice(message) {
  loginNotice.textContent = message;
  loginNotice.hidden = false;
}

function goToDashboard() {
  window.location.replace("./index.html");
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submitButton = loginForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  loginNotice.hidden = true;
  const formData = new FormData(loginForm);

  try {
    const { error } = await supabase.auth.signInWithPassword({
      email: String(formData.get("email")).trim(),
      password: String(formData.get("password")),
    });
    if (error) {
      showLoginNotice(`Could not sign in: ${describeError(error)}`);
      return;
    }
    goToDashboard();
  } catch (error) {
    showLoginNotice(`Could not sign in: ${describeError(error)}`);
  } finally {
    submitButton.disabled = false;
  }
});

supabase.auth.getSession()
  .then(({ data, error }) => {
    if (error) {
      throw error;
    }
    if (data.session) {
      goToDashboard();
    }
  })
  .catch((error) => {
    console.error("Could not check the sign-in session.", error);
    showLoginNotice(`Could not check sign-in status: ${describeError(error)}`);
  });
