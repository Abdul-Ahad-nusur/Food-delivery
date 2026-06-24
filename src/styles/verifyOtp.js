// Create an IIFE to avoid polluting global scope
(function () {

    // Get OTP form element
    const form = document.getElementById('otpForm');

    // Get email display element
    const emailEl = document.getElementById('otpEmail');

    // Get status message element
    const statusEl = document.getElementById('otpStatus');

    // Get verify button
    const verifyBtn = document.getElementById('verifyOtpBtn');

    // Get resend OTP button
    const resendBtn = document.getElementById('resendOtpBtn');

    // Read URL query parameters
    const params = new URLSearchParams(window.location.search);

    // Get email from URL or local storage
    const email =
        params.get('email') ||
        localStorage.getItem('pending-registration-email') ||
        '';

    // Show email address on page
    if (emailEl) {
        emailEl.textContent = email || 'your email';
    }

    // Function to display status messages
    const setStatus = (message, isError = false) => {

        // Stop if status element does not exist
        if (!statusEl) return;

        // Set status text
        statusEl.textContent = message;

        // Change text color depending on error state
        statusEl.style.color =
            isError ? '#b91c1c' : '#0f172a';
    };

    // Helper function for API requests
    const fetchJson = async (url, options) => {

        // Send request
        const response = await fetch(url, options);

        // Parse response JSON
        const data =
            await response.json().catch(() => ({}));

        // Throw error if request fails
        if (!response.ok) {
            throw new Error(
                data.message || 'Request failed.'
            );
        }

        // Return response data
        return data;
    };

    // Check if OTP form exists
    if (form) {

        // Listen for form submission
        form.addEventListener('submit', async (event) => {

            // Prevent page refresh
            event.preventDefault();

            // Get OTP value and remove spaces
            const otp = form.otp.value.trim();

            // Stop if email is missing
            if (!email) {

                setStatus(
                    'Email missing. Please register again.',
                    true
                );

                return;
            }

            // Validate 6 digit OTP
            if (!/^\d{6}$/.test(otp)) {

                setStatus(
                    'Please enter the 6 digit OTP.',
                    true
                );

                return;
            }

            // Disable verify button
            verifyBtn.disabled = true;

            // Show status message
            setStatus('Verifying OTP...');

            try {

                // Send OTP verification request
                const data = await fetchJson(
                    '/api/register/verify-otp',
                    {
                        method: 'POST',

                        // Specify JSON request
                        headers: {
                            'Content-Type': 'application/json'
                        },

                        // Send email and OTP
                        body: JSON.stringify({
                            email,
                            otp
                        })
                    }
                );

                // Remove stored email after successful verification
                localStorage.removeItem(
                    'pending-registration-email'
                );

                // Show success message
                setStatus(
                    'Email verified. Redirecting to login...'
                );

                // Redirect to login page after delay
                setTimeout(() => {

                    window.location.href =
                        data.redirect || '/login';

                }, 800);

            } catch (error) {

                // Show error message
                setStatus(
                    error.message ||
                    'Unable to verify OTP.',
                    true
                );

                // Enable verify button again
                verifyBtn.disabled = false;
            }
        });
    }

    // Check if resend button exists
    if (resendBtn) {

        // Listen for resend button click
        resendBtn.addEventListener('click', async () => {

            // Stop if email is missing
            if (!email) {

                setStatus(
                    'Email missing. Please register again.',
                    true
                );

                return;
            }

            // Disable resend button
            resendBtn.disabled = true;

            // Show loading message
            setStatus('Sending a new OTP...');

            try {

                // Send request to resend OTP
                await fetchJson(
                    '/api/register/resend-otp',
                    {
                        method: 'POST',

                        // Specify JSON request
                        headers: {
                            'Content-Type': 'application/json'
                        },

                        // Send email
                        body: JSON.stringify({
                            email
                        })
                    }
                );

                // Show success message
                setStatus(
                    'A new OTP has been sent.'
                );

            } catch (error) {

                // Show error message
                setStatus(
                    error.message ||
                    'Unable to resend OTP.',
                    true
                );

            } finally {

                // Re-enable resend button
                resendBtn.disabled = false;
            }
        });
    }

})();