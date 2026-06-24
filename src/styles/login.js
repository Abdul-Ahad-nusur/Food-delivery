// Create an IIFE to avoid global scope pollution
(function () {

    // Get the login form element
    const form = document.getElementById('loginForm');

    // Stop execution if form does not exist
    if (!form) return;

    // Listen for form submission
    form.addEventListener('submit', async (event) => {

        // Prevent page reload
        event.preventDefault();

        // Create payload object from form inputs
        const payload = {

            // Get email and remove extra spaces
            email: form.email.value.trim(),

            // Get password value
            password: form.password.value
        };

        try {

            // Send login request to server
            const response = await fetch('/login', {
                method: 'POST',

                // Specify JSON content type
                headers: {
                    'Content-Type': 'application/json'
                },

                // Convert payload object to JSON string
                body: JSON.stringify(payload)
            });

            // Parse response data
            const data = await response.json().catch(() => ({}));

            // Throw error if login failed
            if (!response.ok) {
                throw new Error(
                    data.message || 'Login failed'
                );
            }

            // Save user information in local storage
            localStorage.setItem(
                'food-delivery-user',
                JSON.stringify({

                    // Store customer ID
                    customerId: data.customerId,

                    // Store customer name
                    customerName: data.customerName,

                    // Store customer email
                    customerEmail: data.customerEmail
                })
            );

            // Redirect user after successful login
            window.location.href =
                data.redirect || '/menu';

        } catch (error) {

            // Show error message if login fails
            alert(
                error.message ||
                'Unable to login right now.'
            );
        }

    });

})();