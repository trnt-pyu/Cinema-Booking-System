# Auth component tests

React Testing Library component tests; all listed cases passed in [frontend-components.log](frontend-components.log). `auth.ui.test.jsx` exercises AuthPages and route protection via the app router. Parameterized cases are shown as run.

- src/features/auth/ProfilePage.test.jsx > CineNova profile > validates contact data and sends no privileged attributes
- src/features/auth/auth.ui.test.jsx > authentication UI > redirects unauthenticated users away from admin
- src/features/auth/auth.ui.test.jsx > authentication UI > clears login password when navigating to registration
- src/features/auth/auth.ui.test.jsx > authentication UI > validates registration without sending a request
- src/features/auth/auth.ui.test.jsx > authentication UI > shows the sender error when registration gets 503 NOTIFICATION_UNAVAILABLE
- src/features/auth/auth.ui.test.jsx > authentication UI > shows one neutral notice after registration and never says the email is taken (#110)
- src/features/auth/auth.ui.test.jsx > authentication UI > links the login page to the forgot-password page
- src/features/auth/auth.ui.test.jsx > authentication UI > shows the same notice after a forgot-password request whatever the email (#109)
- src/features/auth/auth.ui.test.jsx > authentication UI > shows the same email delivery error for different forgot-password addresses
- src/features/auth/auth.ui.test.jsx > authentication UI > resets the password with the token from the URL fragment, then clears it and returns to login
- src/features/auth/auth.ui.test.jsx > authentication UI > does not send a reset when the passwords differ or are weak
- src/features/auth/auth.ui.test.jsx > authentication UI > shows an actionable error for an expired link and keeps the token out of the page
- src/features/auth/auth.ui.test.jsx > authentication UI > asks for a new link when the reset page has no token
- src/features/auth/auth.ui.test.jsx > authentication UI > asks for a new link when the reset token is malformed (AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA)
- src/features/auth/auth.ui.test.jsx > authentication UI > asks for a new link when the reset token is malformed (AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA)
- src/features/auth/auth.ui.test.jsx > authentication UI > asks for a new link when the reset token is malformed (AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA%2B)
- src/features/auth/auth.ui.test.jsx > authentication UI > updates the reset token when the fragment changes and strips each fragment from the URL
- src/features/auth/auth.ui.test.jsx > authentication UI > tells a customer to register again and staff to contact an admin when verification fails
- src/features/auth/auth.ui.test.jsx > authentication UI > requires a password for email verification and sends it with the code
- src/features/auth/auth.ui.test.jsx > authentication UI > revokes the new refresh session if loading the profile fails
- src/features/auth/auth.ui.test.jsx > authentication UI > logs in using the API and rejects a customer from the admin page
- src/features/auth/auth.ui.test.jsx > shows backend validation details alongside the matching auth field
