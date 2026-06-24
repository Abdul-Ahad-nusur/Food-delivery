(function () {
    const form = document.getElementById('registerForm');
    const statusEl = document.getElementById('registerStatus');
    const submitBtn = document.getElementById('submitBtn');

    if (!form) return;

    const setStatus = (text, isError) => {
        statusEl.textContent = text;
        statusEl.style.color = isError ? '#b91c1c' : '#0f172a';
    };

    const validate = (data) => {
        if (!data.name || data.name.length < 2) return 'Please enter your name.';
        if (!data.address || data.address.length < 5) return 'Please enter your address.';
        if (!data.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.email)) return 'Valid email required.';
        if (!data.password || data.password.length < 6) return 'Password must be at least 6 characters.';
        return null;
    };

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const payload = {
            name: form.name.value.trim(),
            address: form.address.value.trim(),
            email: form.email.value.trim(),
            password: form.password.value
        };

        const error = validate(payload);
        if (error) {
            setStatus(error, true);
            return;
        }

        submitBtn.disabled = true;
        setStatus('Sending OTP...');

        try {
            const res = await fetch('/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            const data = await res.json().catch(() => ({}));

            if (!res.ok) {
                throw new Error(data.message || 'Registration failed');
            }

            if (data.email) {
                localStorage.setItem('pending-registration-email', data.email);
            }
            setStatus('OTP sent. Redirecting to verification...', false);
            setTimeout(() => { window.location.href = data.redirect || '/verify-otp'; }, 900);
        } catch (err) {
            setStatus(err.message || 'Unable to register.', true);
            submitBtn.disabled = false;
        }
    });
})();
