import type { Lang } from "./api";

export interface HelpSection {
  title: string;
  paragraphs?: string[];
  items?: string[];
}

/** The text of the Help tab. Edit this file to change the instructions. */
export const HELP: Record<Lang, HelpSection[]> = {
  en: [
    {
      title: "1. First start",
      paragraphs: [
        "On the first start, choose the language, then the club type (gym or martial arts), the club name, and the owner account. Use a username of 3 to 32 letters, numbers or underscores, and a password of at least 8 characters. Type the password twice; the two entries must match.",
        "Keep the owner's username and password in a safe place. They are the only way into the club.",
      ],
    },
    {
      title: "2. Signing in and several clubs",
      paragraphs: [
        "On the login screen, choose the club from the dropdown, then enter your username and password. After five wrong passwords the account is locked for one minute; each further mistake doubles the wait, up to fifteen minutes. A correct password clears the count.",
        "Press \"Create new account\" to start a separate club. Its data never mixes with the other clubs.",
      ],
    },
    {
      title: "3. Moving around and Dashboard",
      items: [
        "The sidebar on the right (in Persian) or left (in English) opens each part of the program. The app reopens on the page you used last.",
        "Dashboard (the first item) shows active members, today's check-ins, today's net income (managers), and a list of memberships expiring in the next 7, 14 or 30 days so you can call members before they lapse.",
        "The full-screen button in the sidebar switches between full screen and a normal window. F11 does the same.",
        "Profile edits your own display details and photo. Settings lets you change the theme, the language, the club name, your password and the prices.",
        "In most forms, Ctrl+S (Cmd+S) saves without reaching for the mouse. Amount fields group thousands automatically and accept Persian digits.",
      ],
    },
    {
      title: "4. Members, phone numbers and receipts",
      paragraphs: [
        "Press \"Add member\". Only the first name is required. The last name is optional. Phone number is optional; Persian digits (۰۹۱۲...) are converted automatically. Tick \"Guest\" for a visitor who does not need a subscription. A member's phone number is not shown in the members list; open \"Details\" to see it.",
        "Search matches names or phone numbers, and understands both Persian/Arabic letter forms (ي/ی and ك/ک). Your search stays while you switch pages. \"Export CSV\" saves the current list as an Excel-ready UTF-8 file.",
        "Below the search box, the Sort button orders the list by name, member-since date, payment status (unpaid first, then ending soon, paid and guests) or highest debt. The Filter button narrows the list by payment status, membership (active/inactive), debt and — in martial arts clubs — class. Active filters appear as chips under the buttons; click a chip or \"Clear filters\" to remove them. Export CSV exports the filtered list.",
        "For a regular member you can also record a subscription at the same time: choose the plan (public classes, half-VIP or VIP) and the number of months. The total price is shown before you save. After saving (or selling from Details), a printable payment receipt opens; use \"Print receipt\" or reprint any past payment from Subscription history with \"Receipt\".",
        "When you add a member, the member-since date is saved as today. If you record a subscription at the same time, choose \"Paid now\" and set the payment date (Jalali calendar) to the day the money was really received — the subscription starts on that date and the income is counted there, even if you enter it weeks later. Choose \"Unpaid (add to debt)\" to save the subscription as money the member still owes. You can also add a subscription later in Details with its own payment date.",
        "Use \"Details\" to see the payment status, add a subscription, change the class or view the subscription history. Use \"Deactivate\" for a member who has left; the member's data is kept.",
      ],
    },
    {
      title: "5. Payment colours",
      items: [
        "Green (Paid): more than 7 days remain.",
        "Orange (Ending soon): 7 days or less remain.",
        "Red (Not subscribed): no active subscription, or it has expired.",
        "Blue (Guest): a guest, who has no subscription.",
      ],
    },
    {
      title: "6. Subscriptions",
      paragraphs: [
        "A subscription lasts a number of Jalali months. If the member still has time left, the new subscription starts when the current one ends, so no days are lost.",
        "The duration defaults to 1 month and can be set to 1–24 months. To end the subscription on another date, change the End date field (or choose \"Manual end date…\" in the duration list): the subscription ends on that date, and the price is the monthly price times the number of months the period covers — a started month counts as a whole month.",
        "Every subscription keeps its own payment date: the receipt shows it, and the Accounting report counts the income in the month of that date — not the day you typed it in.",
        "Only the manager can void a subscription, and only the most recent one. A voided subscription no longer counts as paid or as income, but stays in the history.",
      ],
    },
    {
      title: "7. Check-in",
      paragraphs: [
        "Use the \"Check in\" button in the Current class page when members arrive. Click it, tick the members who are present, then click \"Check in selected\". Each member can be checked in once per day; members already checked in today show a tick and cannot be chosen again.",
      ],
    },
    {
      title: "8. Classes (martial arts clubs)",
      items: [
        "Create a class with its name, the days it runs, and a start and end time. Times can be set to any minute.",
        "\"Current class\" shows the class running now, or the next one today, with its members and their payment colours. It refreshes every 30 seconds.",
        "Inactive members stay in a class and are shown dimmed. \"checked in\" next to a name means the member has arrived today.",
        "Deleting a class does not delete its members; they are simply removed from the class.",
      ],
    },
    {
      title: "9. Other income",
      paragraphs: [
        "In Accounting, record payments that are not subscriptions: private classes, tips and other services. Choose a service to use its price, or choose \"Other\" and enter an amount. The price of each service is set by the manager in Settings → Services and prices.",
        "Changing a price later does not change income that was already recorded.",
      ],
    },
    {
      title: "10. Accounting (manager)",
      paragraphs: [
        "Choose a month and year in the Jalali calendar. The report shows income from subscriptions and other services, expenses by category, and the net profit. Add expenses such as rent, salaries, equipment and utilities. \"Export CSV\" saves the report for Excel.",
        "Debts are listed in Accounting too: record a debt for a member (for example months of unpaid classes), receive payments in parts with their payment date, and see the total outstanding debt and this month's debt collections. A debt payment counts as income on its payment date, and every member's debt is shown on their profile as well.",
      ],
    },
    {
      title: "11. Staff accounts and passwords (manager)",
      paragraphs: [
        "The owner and managers can create receptionist accounts and reset a receptionist's password with \"Reset password\". A receptionist can register members, record check-ins and sell subscriptions, but cannot see accounting or change prices.",
        "Everyone can change their own password in Settings → \"Change my password\" by entering their current password and a new password of at least 8 characters.",
      ],
    },
    {
      title: "12. Product sales and inventory",
      paragraphs: [
        "Open \"Product sales\" in the sidebar. Managers first add the products they sell (drinks, sportswear, sports equipment, supplements and other goods) in \"Products & stock\", with a category, unit, sale price and optional barcode and low-stock alert level.",
        "In \"Wholesale purchases\" (managers) record what you bought from suppliers: date, supplier, invoice number, items with quantity and unit cost, and any freight or other purchase costs. The extra costs are added to the cost of the goods and shared across the items by value. Inventory is an asset: purchases increase stock and inventory value, and are not recorded as expenses.",
        "In \"Sell products\" (all staff) choose a product, quantity and price, add one or more items to the sale, optionally pick a member or type a customer name, apply a discount and complete the sale. Stock is reduced automatically, cost of goods sold is calculated with the moving weighted average method, and a printable sales receipt opens. The same product cannot be sold below zero stock.",
        "Each sale can be voided by a manager from \"Sales history\"; the stock returns to the warehouse and the revenue is reversed. A purchase can only be voided while its goods have not been sold. If a purchase is entered with an earlier date, costs are recalculated automatically.",
        "\"Inventory report\" shows product revenue, cost of goods sold, gross profit, purchases, current inventory value at cost and at sale price, sales by product, and low-stock or out-of-stock items. The monthly Accounting report includes product gross profit in net profit, and each product has a \"Stock card\" showing every purchase and sale with its running balance.",
      ],
    },
    {
      title: "13. Backup and restore (manager)",
      paragraphs: [
        "Open \"Backup & restore\" in the sidebar. In the \"Get a backup of data\" card, press \"Create backup\" and choose where to save the `.db` file. Keep the file on a USB drive or another disk, not only on this computer.",
        "In the \"Restore from a backup file\" card, press \"Restore from backup\" and choose a `.db` backup file. It replaces the current data of the open club. Before it does, the current data is copied automatically into the app folder. After a restore, sign in again.",
      ],
    },
    {
      title: "14. Problems",
      items: [
        "The app does not open: restart the computer and try again. If it still fails, send the message shown to the developer (see About).",
        "A name or price looks wrong: check the member's details, or Settings → Services and prices.",
        "Forgotten receptionist password: a manager can set a new one in the Staff page. Forgotten owner password: there is no automatic owner reset, so keep your password safe and keep regular backups.",
      ],
    },
  ],
  fa: [
    {
      title: "۱. اولین اجرا",
      paragraphs: [
        "در اولین اجرا زبان، سپس نوع باشگاه (بدنسازی یا رزمی)، نام باشگاه و حساب مدیر را انتخاب کنید. نام کاربری باید ۳ تا ۳۲ نویسه از حروف انگلیسی، عدد یا خط زیر باشد و رمز عبور حداقل ۸ نویسه. رمز را دو بار وارد کنید؛ هر دو باید یکسان باشند.",
        "نام کاربری و رمز مدیر را در جای امن نگه دارید. این تنها راه ورود به باشگاه است.",
      ],
    },
    {
      title: "۲. ورود و چند باشگاه",
      paragraphs: [
        "در صفحه ورود، باشگاه را از فهرست انتخاب کنید، سپس نام کاربری و رمز را وارد کنید. پس از پنج بار رمز اشتباه، حساب یک دقیقه قفل می‌شود؛ هر اشتباه بعدی مدت انتظار را دو برابر می‌کند، تا حداکثر پانزده دقیقه. ورود درست، شمارش را پاک می‌کند.",
        "برای راه‌اندازی یک باشگاه جداگانه، «ساخت حساب جدید» را بزنید. اطلاعات آن هرگز با باشگاه‌های دیگر مخلوط نمی‌شود.",
      ],
    },
    {
      title: "۳. جابه‌جایی و داشبورد",
      items: [
        "منوی کناری (در سمت راست) هر بخش برنامه را باز می‌کند. برنامه در آخرین صفحه‌ای که باز داشته‌اید دوباره باز می‌شود.",
        "«داشبورد» (گزینه اول) اعضای فعال، حضور امروز، سود خالص امروز (برای مدیر) و فهرست اشتراک‌هایی را نشان می‌دهد که طی ۷، ۱۴ یا ۳۰ روز آینده تمام می‌شوند تا پیش از انقضا با اعضا تماس بگیرید.",
        "دکمه تمام صفحه در منوی کناری بین تمام صفحه و حالت پنجره جابه‌جا می‌کند. کلید F11 همین کار را می‌کند.",
        "«پروفایل» مشخصات و عکس خودتان را تغییر می‌دهد. در «تنظیمات» می‌توانید پوسته رنگی، زبان، نام باشگاه، رمز عبور خود و قیمت‌ها را تغییر دهید.",
        "در بیشتر فرم‌ها با Ctrl+S فرم ذخیره می‌شود. فیلدهای مبلغ سه‌رقمی جدا می‌کنند و ارقام فارسی را هم می‌پذیرند.",
      ],
    },
    {
      title: "۴. اعضا، شماره تلفن و رسید",
      paragraphs: [
        "روی «افزودن عضو» بزنید. فقط نام الزامی است و نام خانوادگی اختیاری است. شماره تلفن هم اختیاری است و ارقام فارسی (۰۹۱۲...) خودکار تبدیل می‌شوند. برای مهمانی که اشتراک ماهانه ندارد، گزینه «مهمان» را فعال کنید. شماره تلفن عضو در فهرست اعضا نمایش داده نمی‌شود؛ برای دیدن آن «جزئیات» را باز کنید.",
        "جستجو بر اساس نام یا شماره تلفن کار می‌کند و شکل‌های عربی و فارسی حروف (ي/ی و ك/ک) را با هم می‌شناسد. متن جستجو هنگام جابه‌جایی بین صفحه‌ها حفظ می‌شود. با «خروجی CSV» فهرست فعلی را در قالب فایل مناسب اکسل ذخیره کنید.",
        "زیر کادر جستجو، دکمه «مرتب‌سازی» فهرست را بر اساس نام، تاریخ عضویت، وضعیت پرداخت (اول پرداخت‌نشده‌ها، سپس رو به پایان، پرداخت‌شده و مهمان) یا بیشترین بدهی مرتب می‌کند. دکمه «فیلتر» فهرست را بر اساس وضعیت پرداخت، وضعیت عضویت (فعال/غیرفعال)، بدهی و در باشگاه‌های رزمی بر اساس کلاس محدود می‌کند. فیلترهای فعال به شکل برچسب زیر دکمه‌ها نمایش داده می‌شوند؛ برای حذف، روی برچسب یا «حذف فیلترها» بزنید. خروجی CSV فهرست فیلترشده را ذخیره می‌کند.",
        "برای عضو عادی می‌توانید همان لحظه اشتراک هم ثبت کنید: طرح (کلاس‌های عمومی، نیمه VIP یا VIP) و تعداد ماه را انتخاب کنید. مبلغ کل پیش از ذخیره نمایش داده می‌شود. پس از ذخیره (یا فروش اشتراک در «جزئیات»)، رسید پرداخت باز می‌شود؛ با «چاپ رسید» آن را چاپ کنید. رسید پرداخت‌های قبلی هم با دکمه «رسید» در سابقه اشتراک‌ها قابل چاپ است.",
        "هنگام افزودن عضو، تاریخ عضویت روی امروز ثبت می‌شود. اگر همان لحظه اشتراک ثبت کنید، گزینه «پرداخت شده» را انتخاب کنید و «تاریخ پرداخت» را با تقویم شمسی روی روزی بگذارید که پول را واقعاً گرفته‌اید — اشتراک از همان تاریخ شروع می‌شود و درآمد در همان تاریخ حساب می‌شود، حتی اگر چند هفته بعد ثبتش کنید. با گزینه «پرداخت نشده (ثبت به‌عنوان بدهی)» اشتراک به‌عنوان بدهی عضو ذخیره می‌شود. بعداً هم می‌توانید در «جزئیات» اشتراک را با تاریخ پرداخت دلخواه ثبت کنید.",
        "با «جزئیات» وضعیت پرداخت را ببینید، اشتراک جدید ثبت کنید، کلاس را تغییر دهید یا سابقه اشتراک‌ها را ببینید. برای عضوی که رفته است «غیرفعال‌سازی» را بزنید؛ اطلاعات او حفظ می‌شود.",
      ],
    },
    {
      title: "۵. رنگ وضعیت پرداخت",
      items: [
        "سبز (پرداخت شده): بیش از ۷ روز باقی مانده است.",
        "نارنجی (رو به پایان): ۷ روز یا کمتر باقی مانده است.",
        "قرمز (بدون اشتراک): اشتراک فعالی ندارد یا منقضی شده است.",
        "آبی (مهمان): عضو مهمان است و اشتراک ندارد.",
      ],
    },
    {
      title: "۶. اشتراک‌ها",
      paragraphs: [
        "اشتراک به تعداد ماه شمسی است. اگر عضو هنوز زمان دارد، اشتراک جدید از پایان اشتراک فعلی شروع می‌شود تا روزی از دست نرود.",
        "مدت اشتراک به‌طور پیش‌فرض ۱ ماه است و می‌توانید ۱ تا ۲۴ ماه انتخاب کنید. برای پایان در تاریخی دیگر، «تاریخ پایان» را عوض کنید (یا در فهرست مدت «تاریخ پایان دلخواه…» را انتخاب کنید): اشتراک در همان تاریخ تمام می‌شود و مبلغ برابر قیمت ماهانه ضرب در تعداد ماه‌هایی است که این مدت را پوشش می‌دهد — ماه شروع‌شده یک ماه کامل حساب می‌شود.",
        "هر اشتراک تاریخ پرداخت خودش را دارد؛ رسید همان تاریخ را نشان می‌دهد و گزارش حسابداری درآمد را در ماهِ همان تاریخ حساب می‌کند، نه روزی که ثبت شده است.",
        "فقط مدیر می‌تواند یک اشتراک را باطل کند، و فقط آخرین اشتراک را. اشتراک باطل‌شده دیگر پرداخت‌شده یا درآمد حساب نمی‌شود، ولی در سابقه می‌ماند.",
      ],
    },
    {
      title: "۷. ثبت حضور",
      paragraphs: [
        "وقتی اعضا می‌آیند، در صفحه «کلاس فعلی» از دکمه «ثبت حضور» استفاده کنید. روی آن بزنید، جلوی نام اعضای حاضر را تیک بزنید و سپس «ثبت حضور انتخاب‌شده‌ها» را بزنید. هر عضو در هر روز یک بار ثبت حضور می‌شود؛ اعضایی که امروز ثبت شده‌اند تیک‌خورده و غیرفعال نمایش داده می‌شوند.",
      ],
    },
    {
      title: "۸. کلاس‌ها (باشگاه رزمی)",
      items: [
        "کلاس را با نام، روزهای برگزاری و ساعت شروع و پایان بسازید. ساعت را می‌توانید به هر دقیقه تنظیم کنید.",
        "«کلاس فعلی» کلاسی را نشان می‌دهد که الان برگزار می‌شود، یا کلاس بعدی امروز، همراه با اعضا و رنگ وضعیت پرداخت آن‌ها. هر ۳۰ ثانیه به‌روز می‌شود.",
        "اعضای غیرفعال در کلاس می‌مانند و کمرنگ نمایش داده می‌شوند. کنار نام «حاضر» یعنی عضو امروز آمده است.",
        "حذف یک کلاس، اعضای آن را حذف نمی‌کند؛ فقط از کلاس خارج می‌شوند.",
      ],
    },
    {
      title: "۹. سایر درآمدها",
      paragraphs: [
        "در حسابداری، پرداخت‌هایی را که اشتراک نیستند ثبت کنید: کلاس خصوصی، انعام و سایر خدمات. یک خدمت را انتخاب کنید تا قیمتش استفاده شود، یا «سایر» را انتخاب کرده و مبلغ را وارد کنید. قیمت هر خدمت را مدیر در تنظیمات → خدمات و قیمت‌ها تعیین می‌کند.",
        "تغییر قیمت بعداً، درآمدی را که قبلاً ثبت شده تغییر نمی‌دهد.",
      ],
    },
    {
      title: "۱۰. حسابداری (مدیر)",
      paragraphs: [
        "ماه و سال شمسی را انتخاب کنید. گزارش، درآمد اشتراک‌ها و سایر خدمات، هزینه‌ها به تفکیک دسته و سود خالص را نشان می‌دهد. هزینه‌هایی مثل اجاره، حقوق، تجهیزات و قبوض را ثبت کنید. با «خروجی CSV» گزارش را برای اکسل ذخیره کنید.",
        "بدهی‌ها در حسابداری هم دیده می‌شوند: برای عضو بدهی ثبت کنید (مثلاً چند ماه کلاس پرداخت‌نشده)، پرداخت‌ها را بخش‌بخش با تاریخ پرداخت دریافت کنید و مجموع بدهی‌های معوق و وصولی بدهی‌های همان ماه را ببینید. پرداخت بدهی در تاریخ پرداخت آن به‌عنوان درآمد حساب می‌شود و بدهی هر عضو در پروفایل او هم نمایش داده می‌شود.",
      ],
    },
    {
      title: "۱۱. حساب‌های کارکنان و رمز عبور (مدیر)",
      paragraphs: [
        "مالک و مدیران می‌توانند حساب پذیرش بسازند و با «بازنشانی رمز عبور» رمز پذیرش را عوض کنند. پذیرش می‌تواند عضو ثبت کند، حضور ثبت کند و اشتراک بفروشد، اما حسابداری را نمی‌بیند و قیمت‌ها را تغییر نمی‌دهد.",
        "همه کاربران می‌توانند در «تنظیمات» ← «تغییر رمز عبور من» با وارد کردن رمز فعلی، رمز جدید خود (حداقل ۸ نویسه) را تغییر دهند.",
      ],
    },
    {
      title: "۱۲. فروش محصولات و انبار",
      paragraphs: [
        "«فروش محصولات» را در منوی کناری باز کنید. مدیر ابتدا کالاهایی را که می‌فروشید (نوشیدنی، پوشاک ورزشی، وسایل ورزشی، مکمل و سایر کالاها) در بخش «کالاها و موجودی» با دسته‌بندی، واحد، قیمت فروش و در صورت نیاز بارکد و حد هشدار موجودی ثبت می‌کند.",
        "در بخش «خرید عمده» (مدیر) خریدهای خود از تأمین‌کننده را ثبت کنید: تاریخ، تأمین‌کننده، شماره فاکتور، اقلام با تعداد و بهای واحد و هزینه حمل یا سایر هزینه‌های خرید. این هزینه‌های اضافه به بهای کالا افزوده و به نسبت ارزش میان اقلام تقسیم می‌شوند. موجودی انبار یک دارایی است: خریدها موجودی و ارزش انبار را افزایش می‌دهند و هزینه محسوب نمی‌شوند.",
        "در بخش «فروش محصولات» (همه کارکنان) کالا، تعداد و قیمت را انتخاب کنید، یک یا چند قلم را به فروش اضافه کنید، در صورت نیاز عضو را انتخاب کنید یا نام مشتری را بنویسید، تخفیف بدهید و فروش را ثبت کنید. موجودی خودکار کم می‌شود، بهای تمام‌شده کالای فروش‌رفته با روش میانگین موزون متحرک محاسبه می‌شود و رسید فروش قابل چاپ باز می‌شود. فروش بیش از موجودی ممکن نیست.",
        "مدیر می‌تواند هر فروش را از «سابقه فروش» باطل کند؛ کالا به انبار برمی‌گردد و درآمد برگشت می‌خورد. خرید تنها زمانی قابل باطل کردن است که کالاهای آن فروخته نشده باشند. اگر خرید با تاریخ قدیمی‌تر ثبت شود، بهای تمام‌شده به‌طور خودکار دوباره محاسبه می‌شود.",
        "«گزارش انبار و سود» درآمد محصولات، بهای تمام‌شده کالای فروش‌رفته، سود ناخالص، خریدهای دوره، ارزش فعلی موجودی به بهای تمام‌شده و به قیمت فروش، فروش به تفکیک کالا و کالاهای کم‌موجود یا ناموجود را نشان می‌دهد. گزارش ماهانه حسابداری سود ناخالص محصولات را در سود خالص منظور می‌کند و هر کالا «کارت کالا» با تمام خریدها و فروش‌ها و مانده آن دارد.",
      ],
    },
    {
      title: "۱۳. پشتیبان‌گیری و بازیابی (مدیر)",
      paragraphs: [
        "«پشتیبان‌گیری و بازیابی» را در منوی کناری باز کنید. در بخش «گرفتن نسخه پشتیبان از اطلاعات» روی «ساخت نسخه پشتیبان» بزنید و محل ذخیره فایل `.db` را انتخاب کنید. فایل را روی فلش یا دیسک دیگری نگه دارید، نه فقط روی همین کامپیوتر.",
        "در بخش «بازیابی اطلاعات از فایل پشتیبان» روی «بازیابی از نسخه پشتیبان» بزنید و فایل `.db` پشتیبان را انتخاب کنید تا جایگزین اطلاعات فعلی باشگاه باز شود. پیش از آن، اطلاعات فعلی به‌طور خودکار در پوشه برنامه کپی می‌شود. پس از بازیابی دوباره وارد شوید.",
      ],
    },
    {
      title: "۱۴. مشکلات",
      items: [
        "برنامه باز نمی‌شود: کامپیوتر را دوباره راه‌اندازی کنید. اگر باز هم خطا داد، پیام نمایش‌داده‌شده را برای سازنده بفرستید (در بخش «درباره سازنده»).",
        "نام یا قیمتی اشتباه است: جزئیات عضو، یا تنظیمات → خدمات و قیمت‌ها را بررسی کنید.",
        "فراموشی رمز پذیرش: مدیر می‌تواند در صفحه کارکنان رمز جدید بسازد. فراموشی رمز مالک: بازیابی خودکار رمز مالک وجود ندارد؛ رمز را امن نگه دارید و به‌طور منظم نسخه پشتیبان بگیرید.",
      ],
    },
  ],
  ku: [
    {
      title: "١. یەکەم دەستپێکردن",
      paragraphs: [
        "لە یەکەم جاردا، زمان هەڵبژێرە، پاشان جۆری یانە (لەشجوانی یان هونەرە جەنگییەکان)، ناوی یانە و هەژماری خاوەن. ناوی بەکارهێنەر لە ٣ تا ٣٢ پیت، ژمارە یان هێڵی ژێرەوە بەکاربهێنە، و وشەی نهێنی لانیکەم ٨ پیت بێت. وشەی نهێنی دوو جار بنووسە؛ هەردوو دەبێت یەکسان بن.",
        "ناوی بەکارهێنەر و وشەی نهێنی خاوەن لە شوێنێکی سەلامەت بهێڵەوە. ئەوان تەنها ڕێگای چوونەژوورەوەن بۆ یانەکە.",
      ],
    },
    {
      title: "٢. چوونەژوورەوە و چەند یانە",
      paragraphs: [
        "لە شاشەی چوونەژوورەوە، یانەکە لە لیستی هەڵبژاردن هەڵبژێرە، پاشان ناوی بەکارهێنەر و وشەی نهێنیت بنووسە. دوای پێنج وشەی نهێنی هەڵە، هەژمارەکە بۆ یەک خولەک داخراو دەبێت؛ هەر هەڵەیەکی تر ماوەی چاوەڕوانی دوو هێندە دەکات، تا پازدە خولەک. وشەی نهێنی دروست ژماردنەکە پاک دەکاتەوە.",
        "«دروستکردنی هەژماری نوێ» دابگرە بۆ دەستپێکردنی یانەیەکی جیاواز. زانیارییەکانی هەرگیز لەگەڵ یانەکانی تر تێکەڵ نابێت.",
      ],
    },
    {
      title: "٣. جوڵەکردن و داشبۆرد",
      items: [
        "مێنیوی لاوەکی لە بەشی ڕاست (بە کوردی و فارسی) یان چەپ (بە ئینگلیزی) هەر بەشێکی بەرنامەکە دەکاتەوە. ئەپەکە لەو پەڕەیە دەکرێتەوە کە دوایین جار بەکارتهێناوە.",
        "داشبۆرد (یەکەم بەند) ئەندامانی چالاک، ئامادەبوونەکانی ئەمڕۆ، قازانجی سافی ئەمڕۆ (بۆ بەڕێوەبەران) و لیستی ئەشتراکەکانی کۆتاییهاتنیان لە ٧، ١٤ یان ٣٠ ڕۆژی داهاتوودا نیشان دەدات، بۆ ئەوەی پێش کۆتاییهاتن پەیوەندی بە ئەندامانەوە بکەیت.",
        "دوگمەی پڕ بە شاشە لە مێنیوی لاوەکی لە نێوان پڕ بە شاشە و پەنجەرەی ئاسایی دەگۆڕێت. F11 هەمان کار دەکات.",
        "پرۆفایل زانیارییەکانی پیشاندانی خۆت و وێنەکەت دەستکاری دەکات. ڕێکخستنەکان ڕێگەت پێدەدات ڕووکار، زمان، ناوی یانە، وشەی نهێنی خۆت و نرخەکان بگۆڕیت.",
        "لە زۆربەی فۆڕمەکاندا، Ctrl+S (Cmd+S) بێ ئەوەی دەست بۆ ماوس ببەیت پاشەکەوت دەکات. خانەکانی بڕ خۆکارانە هەزارەکان جیادەکەنەوە و ژمارە فارسی و عەرەبییەکانیش وەردەگرن.",
      ],
    },
    {
      title: "٤. ئەندامان، ژمارە تەلەفۆن و وەسڵەکان",
      paragraphs: [
        "«زیادکردنی ئەندام» دابگرە. تەنها ناوی یەکەم پێویستە. ناوی خێزانی ئارەزوومەندانەیە. ژمارە تەلەفۆن ئارەزوومەندانەیە؛ ژمارە فارسییەکان (۰۹۱۲...) بە شێوەیەکی خۆکار دەگۆڕدرێن. «میوان» نیشان بکە بۆ سەردانکەرێک کە پێویستی بە ئەشتراک نییە. ژمارە تەلەفۆنی ئەندام لە لیستی ئەندامان پیشان نادرێت؛ بۆ بینینی «وردەکارییەکان» بکەرەوە.",
        "گەڕان ناو یان ژمارە تەلەفۆن دەگەڕێت و شێوەکانی پیتی فارسی/عەرەبی (ي/ی و ك/ک) دەناسێت. گەڕانەکەت کاتێک لە پەڕەکان دەگۆڕیت دەمێنێتەوە. «هەناردەکردنی CSV» لیستی ئێستا وەک فایلێکی UTF-8 بۆ ئێکسڵ پاشەکەوت دەکات.",
        "لە ژێر خانەی گەڕان، دوگمەی «ڕیزکردن» لیستەکە بەپێی ناو، بەرواری ئەندامبوون، دۆخی پارەدان (سەرەتا پارەنەدراوەکان، پاشان نزیک لە کۆتایی، پارەدراو و میوان) یان زۆرترین قەرز ڕیز دەکات. دوگمەی «فلتەر» لیستەکە بەپێی دۆخی پارەدان، ئەندامێتی (چالاک/ناچالاک)، قەرز و لە یانەکانی هونەرە جەنگییەکان بەپێی پۆل سنووردار دەکات. فلتەرە چالاکەکان وەک تاگ لە ژێر دوگمەکان پیشان دەدرێن؛ بۆ لابردنیان کرتە لە تاگ یان «سڕینەوەی فلتەرەکان» بکە. هەناردەکردنی CSV لیستی فلتەرکراو پاشەکەوت دەکات.",
        "بۆ ئەندامێکی ئاسایی دەتوانیت هەمان کات ئەشتراکیش تۆمار بکەیت: پلان (پۆلە گشتییەکان، نیوە VIP یان VIP) و ژمارەی مانگەکان هەڵبژێرە. کۆی نرخ پێش پاشەکەوتکردن پیشان دەدرێت. دوای پاشەکەوتکردن (یان فرۆشتن لە «وردەکارییەکان»)، وەسڵی پارەدانی چاپکراو دەکرێتەوە؛ «چاپکردنی وەسڵ» دابگرە، یان هەر پارەدانێکی پێشووتر لە مێژووی ئەشتراک بە «وەسڵ» دووبارە چاپ بکە.",
        "کاتێک ئەندام زیاد دەکەیت، بەرواری ئەندامبوون بە ئەمڕۆ تۆمار دەکرێت. ئەگەر هەمان کات ئەشتراک تۆمار بکەیت، «پارەدراو» هەڵبژێرە و «بەرواری پارەدان» بە ڕۆژژمێری کۆچی لەسەر ئەو ڕۆژە دابنێ کە پارەکەت بەڕاستی وەرگرتووە — ئەشتراک لەو بەروارە دەست پێدەکات و داهات لەوێ هەژمار دەکرێت، تەنانەت ئەگەر چەند هەفتەیەک دواتر تۆماری بکەیت. بە «پارەنەدراو (وەک قەرز تۆمار بکە)» ئەشتراکەکە وەک قەرزی ئەندام پاشەکەوت دەکرێت. دواتریش دەتوانیت لە «وردەکارییەکان» ئەشتراک بە بەرواری پارەدانی دڵخواز تۆمار بکەیت.",
        "«وردەکارییەکان» بەکاربهێنە بۆ بینینی دۆخی پارەدان، زیادکردنی ئەشتراک، گۆڕینی پۆل یان بینینی مێژووی ئەشتراک. «ناچالاککردن» بۆ ئەندامێک کە ڕۆیشتووە بەکاربهێنە؛ زانیارییەکانی دەپارێزرێت.",
      ],
    },
    {
      title: "٥. ڕەنگەکانی پارەدان",
      items: [
        "سەوز (پارەدراو): زیاتر لە ٧ ڕۆژ ماوە.",
        "پرتەقاڵی (نزیکە لە کۆتایی): ٧ ڕۆژ یان کەمتر ماوە.",
        "سوور (بێ ئەشتراک): ئەشتراکی چالاک نییە، یان کۆتایی هاتووە.",
        "شین (میوان): میوانە و ئەشتراکی نییە.",
      ],
    },
    {
      title: "٦. ئەشتراکەکان",
      paragraphs: [
        "ئەشتراک بۆ ماوەی چەند مانگێکی کۆچییە. ئەگەر ئەندام هێشتا کاتێکی ماوە، ئەشتراکی نوێ کاتێک ئەشتراکی ئێستا کۆتایی دێت دەست پێدەکات، بۆ ئەوەی هیچ ڕۆژێک لەدەست نەچێت.",
        "ماوەکە بە شێوەی بنەڕەتی ١ مانگە و دەتوانیت ١ تا ٢٤ مانگ هەڵبژێریت. بۆ کۆتاییهاتن لە بەروارێکی تر، «بەرواری کۆتایی» بگۆڕە (یان لە لیستی ماوە «بەرواری کۆتایی دڵخواز…» هەڵبژێرە): ئەشتراک لەو بەروارە کۆتایی دێت و نرخ یەکسانە بە نرخی مانگانە لێکدراو لە ژمارەی ئەو مانگانەی کە ئەم ماوەیە دەیانگرێتەوە — مانگی دەستپێکراو وەک مانگێکی تەواو هەژمار دەکرێت.",
        "هەر ئەشتراکێک بەرواری پارەدانی خۆی هەیە؛ وەسڵەکە ئەو بەروارە نیشان دەدات و ڕاپۆرتی ژمێریاریش داهات لە مانگی ئەو بەروارە هەژمار دەکات، نەک ڕۆژی تۆمارکردنەکەی.",
        "تەنها بەڕێوەبەر دەتوانێت ئەشتراک هەڵبوەشێنێتەوە، و تەنها دوایین ئەشتراک. ئەشتراکی هەڵوەشێنراوەتەوە دیگر وەک پارەدراو یان داهات هەژمار ناکرێت، بەڵام لە مێژوودا دەمێنێتەوە.",
      ],
    },
    {
      title: "٧. ئامادەبوون",
      paragraphs: [
        "کاتێک ئەندامان دێن، لە پەڕەی «پۆلی ئێستا» دوگمەی «تۆمارکردنی ئامادەبوون» بەکاربهێنە. کلیکی بکە، لەبەردەم ناوی ئەندامانی ئامادە تیک بکە، پاشان «تۆمارکردنی ئامادەبوونی هەڵبژێردراوەکان» دابگرە. هەر ئەندامێک ڕۆژانە یەک جار ئامادە دەکرێت؛ ئەندامانی ئەمڕۆ تیکخراو و ناچالاک پیشان دەدرێن.",
      ],
    },
    {
      title: "٨. پۆلەکان (یانەکانی هونەرە جەنگییەکان)",
      items: [
        "پۆلێک بە ناو، ڕۆژەکانی بەڕێوەچوون و کاتی دەستپێکردن و کۆتایی دروست بکە. کاتەکان دەتوانرێت بۆ هەر خولەکێک دیاری بکرێن.",
        "«پۆلی ئێستا» ئەو پۆلە نیشان دەدات کە ئێستا بەڕێوەدەچێت، یان پۆلی داهاتووی ئەمڕۆ، لەگەڵ ئەندامەکانی و ڕەنگەکانی پارەدانیان. هەر ٣٠ چرکە نوێ دەبێتەوە.",
        "ئەندامانی ناچالاک لە پۆلەکەدا دەمێننەوە و بە ڕەنگی کاڵ پیشان دەدرێن. «ئامادەبووە» لەتەنیشت ناوەکە واتە ئەندامەکە ئەمڕۆ هاتووە.",
        "سڕینەوەی پۆل ئەندامەکانی ناسڕێتەوە؛ تەنها لە پۆلەکە لادەبرێن.",
      ],
    },
    {
      title: "٩. داهاتەکانی تر",
      paragraphs: [
        "لە ژمێریاری، ئەو پارەدانانە تۆمار بکە کە ئەشتراک نین: پۆلە تایبەتەکان، انعام و خزمەتگوزارییەکانی تر. خزمەتگوزارییەک هەڵبژێرە بۆ بەکارهێنانی نرخەکەی، یان «هیتر» هەڵبژێرە و بڕێک بنووسە. نرخی هەر خزمەتگوزارییەک لەلایەن بەڕێوەبەر لە ڕێکخستنەکان ← خزمەتگوزارییەکان و نرخەکان دیاری دەکرێت.",
        "گۆڕینی نرخ دواتر داهاتی تۆمارکراوی پێشوو ناگۆڕێت.",
      ],
    },
    {
      title: "١٠. ژمێریاری (بەڕێوەبەر)",
      paragraphs: [
        "مانگ و ساڵێک لە ڕۆژژمێری کۆچی هەڵبژێرە. ڕاپۆرتەکە داهات لە ئەشتراکەکان و خزمەتگوزارییەکانی تر، خەرجییەکان بەپێی جۆر و قازانجی ساف نیشان دەدات. خەرجییەکانی وەک کرێی شوێن، مووچە، ئامێر و کارەبا و ئاو زیاد بکە. «هەناردەکردنی CSV» ڕاپۆرتەکە بۆ ئێکسڵ پاشەکەوت دەکات.",
        "قەرزەکان لە ژمێریاریشدا دەبینرێن: بۆ ئەندام قەرز تۆمار بکە (بۆ نموونە چەند مانگ پۆلی پارەنەدراو)، پارەدانەکان بەش بەش لەگەڵ بەرواری پارەدان وەربگرە و کۆی قەرزەکانی ماوە و وەرگیراوەکانی ئەو مانگە ببینە. پارەدانی قەرز لە بەرواری پارەدانەکەی وەک داهات هەژمار دەکرێت و قەرزی هەر ئەندامێک لە پرۆفایلەکەشیدا پیشان دەدرێت.",
      ],
    },
    {
      title: "١١. هەژمارەکانی کارمەندان و وشەی نهێنی (بەڕێوەبەر)",
      paragraphs: [
        "خاوەن و بەڕێوەبەران دەتوانن هەژماری کارمەندی پێشوازی دروست بکەن و بە «سەرلەنوێ دانانی وشەی نهێنی» وشەی نهێنی کارمەندی پێشوازی سەرلەنوێ دابنێن. کارمەندی پێشوازی دەتوانێت ئەندام تۆمار بکات، ئامادەبوون تۆمار بکات و ئەشتراک بفرۆشێت، بەڵام ناتوانێت ژمێریاری ببینێت یان نرخەکان بگۆڕێت.",
        "هەمووان دەتوانن لە ڕێکخستنەکان ← «گۆڕینی وشەی نهێنی خۆم» بە نووسینی وشەی نهێنی ئێستا و وشەی نهێنی نوێ (لانیکەم ٨ پیت) وشەی نهێنی خۆیان بگۆڕن.",
      ],
    },
    {
      title: "١٢. فرۆشتنی بەرهەمەکان و کۆگا",
      paragraphs: [
        "«فرۆشتنی بەرهەمەکان» لە مێنیوی لاوەکی بکەرەوە. بەڕێوەبەر سەرەتا ئەو بەرهەمانە زیاد دەکات کە دەیانفرۆشن (خواردنەوە، جلوبەرگی وەرزشی، ئامێری وەرزشی، تەواوکەر و کاڵای تر) لە «بەرهەمەکان و کۆگا»، لەگەڵ جۆر، یەکە، نرخی فرۆشتن و بە ئارەزووی خۆی بارکۆد و ئاستی ئاگادارکردنەوەی کەمبوونی کۆگا.",
        "لە «کڕینی کۆمەڵی» (بەڕێوەبەر) ئەوەی لە دابینکەران کڕیوت تۆمار بکە: بەروار، دابینکەر، ژمارەی پسوولە، بەندەکان لەگەڵ بڕ و تێچووی یەکە، و هەر کرێی گواستنەوە یان خەرجییەکی تری کڕین. ئەم خەرجییە زیادانە بۆ تێچووی کاڵاکان زیاد دەکرێن و بەپێی بەها بەسەر بەندەکان دابەش دەکرێن. کۆگا داراییە: کڕینەکان کۆگا و بەهای کۆگا زیاد دەکەن و وەک خەرجی تۆمار ناکرێن.",
        "لە «فرۆشتنی بەرهەمەکان» (هەموو کارمەندان) بەرهەم، بڕ و نرخ هەڵبژێرە، یەک یان زیاتر بەند زیاد بکە بۆ فرۆشتنەکە، بە ئارەزووی خۆت ئەندامێک هەڵبژێرە یان ناوی کڕیار بنووسە، داشکاندن دابنێ و فرۆشتنەکە تەواو بکە. کۆگا بە شێوەیەکی خۆکار کەم دەبێتەوە، تێچووی کاڵای فرۆشراو بە شێوازی تێکڕای کێشراوی جوڵاو هەژمار دەکرێت و وەسڵی فرۆشتنی چاپکراو دەکرێتەوە. فرۆشتنی زیاتر لە کۆگا ئەنجام نادرێت.",
        "بەڕێوەبەر دەتوانێت هەر فرۆشتنێک لە «مێژووی فرۆشتن» هەڵبوەشێنێتەوە؛ کاڵاکان دەگەڕێنەوە کۆگا و داهاتەکە دەگەڕێندرێتەوە. کڕین تەنها کاتێک دەتوانرێت هەڵبوەشێندرێتەوە کە کاڵاکانی نەفرۆشرابن. ئەگەر کڕینێک بە بەرواری کۆنتر تۆمار بکرێت، تێچووەکان بە شێوەیەکی خۆکار دووبارە هەژمار دەکرێن.",
        "«ڕاپۆرتی کۆگا و قازانج» داهاتی بەرهەمەکان، تێچووی کاڵای فرۆشراو، قازانجی گشتی، کڕینەکانی ماوەکە، بەهای ئێستای کۆگا بە تێچوو و بە نرخی فرۆشتن، فرۆشتن بەپێی بەرهەم و بەرهەمەکانی کەم کۆگا یان نەبوو لە کۆگا نیشان دەدات. ڕاپۆرتی مانگانەی ژمێریاریش قازانجی گشتی بەرهەمەکان لە قازانجی سافدا دەگرێتەوە، و هەر بەرهەمێک «کارتی کاڵا»ی هەیە کە هەموو کڕین و فرۆشتنەکان و ماوەی مانەوەی نیشان دەدات.",
      ],
    },
    {
      title: "١٣. کۆپی یەدەگ و گەڕاندنەوە (بەڕێوەبەر)",
      paragraphs: [
        "«کۆپی یەدەگ و گەڕاندنەوە» لە مێنیوی لاوەکی بکەرەوە. لە بەشی «وەرگرتنی کۆپی یەدەگ لە زانیارییەکان» «دروستکردنی کۆپی یەدەگ» دابگرە و شوێنی پاشەکەوتکردنی فایلی .db هەڵبژێرە. فایلەکە لەسەر فلاش یان دیسکێکی تر بهێڵەوە، نەک تەنها لەسەر ئەم کۆمپیوتەرە.",
        "لە بەشی «گەڕاندنەوە لە فایلی کۆپی یەدەگ» «گەڕاندنەوە لە کۆپی یەدەگ» دابگرە و فایلێکی .db هەڵبژێرە. ئەمە زانیارییەکانی ئێستای یانەکە دەگۆڕێت. پێش ئەوە، زانیارییەکانی ئێستا بە شێوەیەکی خۆکار لە فۆڵدەری ئەپەکە کۆپی دەکرێن. دوای گەڕاندنەوە، دووبارە بچۆرە ژوورەوە.",
      ],
    },
    {
      title: "١٤. کێشەکان",
      items: [
        "ئەپەکە ناکرێتەوە: کۆمپیوتەرەکە دووبارە ڕێستارت بکە و دووبارە هەوڵ بدە. ئەگەر هێشتا سەرکەوتوو نەبوو، ئەو پەیامەی پیشاندراو بۆ گەشەپێدەر بنێرە (بەشی دەربارەی).",
        "ناو یان نرخێک هەڵەیە: وردەکارییەکانی ئەندام، یان ڕێکخستنەکان ← خزمەتگوزارییەکان و نرخەکان بپشکنە.",
        "وشەی نهێنی کارمەندی پێشوازی لەبیرچووە: بەڕێوەبەر دەتوانێت لە پەڕەی کارمەندان یەکێکی نوێ دابنێت. وشەی نهێنی خاوەن لەبیرچووە: سەرلەنوێ دانانی خۆکاری وشەی نهێنی خاوەن بوونی نییە؛ وشەی نهێنی خۆت بپارێزە و بەردەوام کۆپی یەدەگ بهێڵەوە.",
      ],
    },
  ],
};
