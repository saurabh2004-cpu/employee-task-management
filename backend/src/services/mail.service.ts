import nodemailer from 'nodemailer';

interface SendEmailOptions {
  to: string;
  subject: string;
  text?: string;
  html?: string;
}

const getTransporter = () => {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '587'),
    secure: process.env.SMTP_PORT === '465',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASSWORD,
    },
  });
};

export const sendEmail = async (options: SendEmailOptions): Promise<void> => {
  try {
    const transporter = getTransporter();
    
    // Fallback log if SMTP credentials aren't provided
    if (!process.env.SMTP_HOST || !process.env.SMTP_USER) {
      console.warn(`[MailService] SMTP credentials missing. Email would have been sent to: ${options.to}`);
      console.warn(`[MailService] Subject: ${options.subject}`);
      return;
    }

    await transporter.sendMail({
      from: process.env.SMTP_FROM || `"Remorques Labelle" <noreply@example.com>`,
      to: options.to,
      subject: options.subject,
      text: options.text,
      html: options.html,
    });
    
    console.log(`[MailService] Email sent successfully to ${options.to}`);
  } catch (error) {
    console.error(`[MailService] Failed to send email to ${options.to}:`, error);
    throw error;
  }
};
